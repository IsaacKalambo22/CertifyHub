import type { RoleChangeRejection } from "../domain/role-grant-policy";
import { canChangeStatus, SUPER_ADMIN_ROLE } from "../domain/role-grant-policy";
import { firstRejectedRole, loadManager, rolesByKeys } from "./authorise";
import type { ActorRef, IdentityDeps, RequestContext } from "./deps";
import { guardLastSuperAdmin } from "./guards";
import type { InvitationRecord, RoleRecord, UserSearch, UserStatus, UserSummary } from "./ports";

export const USERS_PAGE_SIZE = 25;

// --- Reads --------------------------------------------------------------------

export type UserListFilters = { query?: string; roleKey?: string; status?: UserStatus; page?: number };

export async function listUsers(deps: IdentityDeps, actor: ActorRef, filters: UserListFilters) {
  const r = deps.store.repositories;
  await loadManager(r, actor);
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const search: UserSearch = {
    query: filters.query?.slice(0, 100),
    roleKey: filters.roleKey,
    status: filters.status,
    skip: (page - 1) * USERS_PAGE_SIZE,
    take: USERS_PAGE_SIZE,
  };
  const { items, total } = await r.users.search(actor.organisationId, search);
  return { items, total, page, pageCount: Math.max(1, Math.ceil(total / USERS_PAGE_SIZE)) };
}

export type GrantableRole = RoleRecord & { grantable: boolean; reason?: RoleChangeRejection };

/** Every role, marked with whether this actor may grant it (for forms; the write path re-checks). */
export async function grantableRoles(deps: IdentityDeps, actor: ActorRef, targetUserId = ""): Promise<GrantableRole[]> {
  const r = deps.store.repositories;
  const manager = await loadManager(r, actor);
  return (await r.roles.list()).map((role) => {
    const rejected = firstRejectedRole(actor, manager, targetUserId, [role]);
    return { ...role, grantable: !rejected, reason: rejected?.reason };
  });
}

export type UserAdminView = {
  user: UserSummary;
  roles: GrantableRole[];
  invitation: InvitationRecord | null;
  /** Every invitation this organisation sent the user (for the activity history). */
  invitationIds: string[];
  isSelf: boolean;
  /** Whether this actor may change the user's status (not self, and may manage all their roles). */
  canChangeStatus: boolean;
};

/** One member of the actor's organisation, with what the actor may do to them. Null if not a member. */
export async function getUserForAdmin(deps: IdentityDeps, actor: ActorRef, userId: string): Promise<UserAdminView | null> {
  const r = deps.store.repositories;
  const manager = await loadManager(r, actor);
  const user = await r.users.findMember(actor.organisationId, userId);
  if (!user) return null;

  const all = await r.roles.list();
  const roles = all.map((role) => {
    const rejected = firstRejectedRole(actor, manager, user.id, [role]);
    return { ...role, grantable: !rejected, reason: rejected?.reason };
  });
  const held = all.filter((role) => user.roleKeys.includes(role.key));
  return {
    user,
    roles,
    invitation: await r.invitations.findLatestPending(actor.organisationId, user.id),
    invitationIds: await r.invitations.idsForUser(actor.organisationId, user.id),
    isSelf: user.id === actor.userId,
    canChangeStatus: canChangeStatus(actor.userId, user.id) && !firstRejectedRole(actor, manager, user.id, held),
  };
}

export const OVERVIEW_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export type UserOverview = {
  total: number;
  active: number;
  disabled: number;
  /** ACTIVE accounts that can't use the app until they verify their email. */
  unverified: number;
  invitations: { usable: number; expiringSoon: number; expired: number };
  /** One entry per UTC day, oldest first, today last; days without new users are 0. */
  newPerDay: Array<{ day: string; count: number }>;
};

/** Figures for the administrators' dashboard, for the actor's organisation only. */
export async function getUserOverview(deps: IdentityDeps, actor: ActorRef): Promise<UserOverview> {
  const r = deps.store.repositories;
  await loadManager(r, actor);
  const now = deps.now();
  const today = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
  const first = new Date(today - (OVERVIEW_DAYS - 1) * DAY_MS);
  const [status, perDay, invitations] = await Promise.all([
    r.users.statusCounts(actor.organisationId),
    r.users.createdPerDay(actor.organisationId, first),
    r.invitations.pendingCounts(actor.organisationId, now, new Date(now.getTime() + 2 * DAY_MS)),
  ]);
  return {
    total: status.ACTIVE + status.INVITED + status.DISABLED,
    active: status.ACTIVE,
    disabled: status.DISABLED,
    unverified: status.unverified,
    invitations,
    newPerDay: Array.from({ length: OVERVIEW_DAYS }, (_, i) => {
      const day = new Date(first.getTime() + i * DAY_MS).toISOString().slice(0, 10);
      return { day, count: perDay[day] ?? 0 };
    }),
  };
}

export async function listRolesForAdmin(deps: IdentityDeps, actor: ActorRef) {
  const r = deps.store.repositories;
  await loadManager(r, actor);
  const [roles, counts] = await Promise.all([r.roles.list(), r.roles.memberCounts(actor.organisationId)]);
  return roles.map((role) => ({ ...role, memberCount: counts[role.key] ?? 0 }));
}

export async function getRoleForAdmin(deps: IdentityDeps, actor: ActorRef, roleKey: string) {
  const r = deps.store.repositories;
  const manager = await loadManager(r, actor);
  const role = await r.roles.findByKey(roleKey);
  if (!role) return null;
  const members = await r.roles.members(role.key, actor.organisationId);
  return {
    role,
    members: members.map((m) => ({ ...m, canRevoke: !firstRejectedRole(actor, manager, m.id, [role]) })),
  };
}

// --- Writes -------------------------------------------------------------------

export type RoleChangeResult =
  | { status: "assigned" | "revoked" | "unchanged" }
  | { status: "not_found" }
  /** Revoking would leave the user outside the organisation (see below). */
  | { status: "last_role" }
  | { status: "role_not_allowed"; roleKey: string; reason: RoleChangeRejection };

/**
 * Grants or revokes one role for a member of the actor's organisation. The
 * actor and target rows are locked (in id order) and the actor's permissions
 * re-read inside the transaction. Revoking SUPER_ADMIN takes the
 * last-SUPER_ADMIN guard first.
 *
 * Roles and invitations are what tie a user to an organisation. Revoking the
 * only role of someone who was never invited would remove them from every
 * admin screen with no way back, so it is refused: assign another role first,
 * or disable the account.
 */
export async function changeUserRole(
  deps: IdentityDeps,
  actor: ActorRef,
  input: { userId: string; roleKey: string; grant: boolean },
  ctx: Pick<RequestContext, "ip">,
): Promise<RoleChangeResult> {
  return deps.store.transaction(async (r): Promise<RoleChangeResult> => {
    // The SUPER_ADMIN role lock is always taken before user rows, by every path, so lock order is consistent.
    if (!input.grant && input.roleKey === SUPER_ADMIN_ROLE) await r.roles.lockRole(SUPER_ADMIN_ROLE);
    const manager = await loadManager(r, actor, { lock: true, extraLockIds: [input.userId] });

    const target = await r.users.findMember(actor.organisationId, input.userId);
    const role = await r.roles.findByKey(input.roleKey);
    if (!target || !role) return { status: "not_found" };

    const rejected = firstRejectedRole(actor, manager, target.id, [role]);
    if (rejected) return { status: "role_not_allowed", ...rejected };

    if (!input.grant && role.key === SUPER_ADMIN_ROLE) await guardLastSuperAdmin(r, actor.organisationId, target.id);

    if (!input.grant && target.roleKeys.length === 1 && target.roleKeys[0] === role.key) {
      const invitations = await r.invitations.idsForUser(actor.organisationId, target.id);
      if (invitations.length === 0) return { status: "last_role" };
    }

    const changed = input.grant
      ? await r.roles.assign(target.id, role.id, actor.organisationId)
      : await r.roles.revoke(target.id, role.id, actor.organisationId);
    if (!changed) return { status: "unchanged" };

    await r.audit.record({
      action: input.grant ? "user.role_assigned" : "user.role_revoked",
      organisationId: actor.organisationId,
      actorId: actor.userId,
      entityType: "User",
      entityId: target.id,
      metadata: { roleKey: role.key },
      ip: ctx.ip,
    });
    return { status: input.grant ? "assigned" : "revoked" };
  });
}

export type StatusChangeResult =
  | { status: "changed"; from: UserStatus; to: UserStatus }
  | { status: "unchanged" }
  | { status: "not_found" }
  | { status: "self" }
  | { status: "role_not_allowed"; roleKey: string; reason: RoleChangeRejection };

/**
 * Disables or re-enables a member. Disabling ends every session (sessionVersion)
 * and revokes pending invitations. Re-enabling an account that never set a
 * password returns it to INVITED (send it a new invitation from the user page),
 * never to ACTIVE. The actor must be allowed to manage every role the target
 * holds, and never acts on themselves.
 */
export async function setUserStatus(
  deps: IdentityDeps,
  actor: ActorRef,
  input: { userId: string; status: "ACTIVE" | "DISABLED" },
  ctx: Pick<RequestContext, "ip">,
): Promise<StatusChangeResult> {
  if (!canChangeStatus(actor.userId, input.userId)) return { status: "self" };

  return deps.store.transaction(async (r): Promise<StatusChangeResult> => {
    if (input.status === "DISABLED") await r.roles.lockRole(SUPER_ADMIN_ROLE);
    const manager = await loadManager(r, actor, { lock: true, extraLockIds: [input.userId] });

    const target = await r.users.findMember(actor.organisationId, input.userId);
    if (!target) return { status: "not_found" };
    const rejected = firstRejectedRole(actor, manager, target.id, await rolesByKeys(r, target.roleKeys));
    if (rejected) return { status: "role_not_allowed", ...rejected };
    if (input.status === "ACTIVE" && target.status !== "DISABLED") return { status: "unchanged" };
    if (input.status === "DISABLED" && target.status === "DISABLED") return { status: "unchanged" };

    let to: UserStatus = input.status;
    if (input.status === "DISABLED") {
      await guardLastSuperAdmin(r, actor.organisationId, target.id);
      await r.invitations.revokePendingForUser(actor.organisationId, target.id);
    } else {
      // Never activate an account nobody can sign in to; it goes back to awaiting an invitation.
      const record = await r.users.findById(target.id);
      if (!record?.passwordHash) to = "INVITED";
    }

    await r.users.setStatus(target.id, to); // increments sessionVersion
    const base = { organisationId: actor.organisationId, actorId: actor.userId, entityType: "User", entityId: target.id, ip: ctx.ip } as const;
    await r.audit.record({ ...base, action: "user.status_changed", metadata: { from: target.status, to } });
    await r.audit.record({ ...base, action: "user.sessions_revoked", metadata: { reason: "status_changed" } });
    return { status: "changed", from: target.status, to };
  });
}
