import { invitationEmail } from "@/infrastructure/email/templates";
import { hashPassword } from "@/infrastructure/security/password";
import { hashToken, issueToken, isWellFormedToken } from "@/infrastructure/security/tokens";
import { ForbiddenError } from "@/lib/errors";
import {
  acceptInvitationSchema,
  hoursFrom,
  INVITATION_TTL_HOURS,
  invitationSchema,
} from "../domain/registration";
import { evaluateRoleChange, type RoleChangeRejection } from "../domain/role-grant-policy";
import { checkRateLimits, link, type ActorRef, type IdentityDeps, type RateLimited, type RequestContext } from "./deps";
import { EmailInUseError } from "./errors";
import type { IdentityRepositories, InvitationRecord, RoleRecord } from "./ports";

export const ACCEPT_INVITATION_PATH = "/accept-invitation/open";

type Authorised = { permissions: Set<string>; roleKeys: string[]; name: string };

/**
 * Re-reads the actor inside the transaction (row-locked), so a grant can't
 * succeed on permissions revoked a moment ago. Never trusts the caller's copy.
 */
async function authoriseManager(r: IdentityRepositories, actor: ActorRef): Promise<Authorised> {
  await r.users.lockForUpdate([actor.userId]);
  const user = await r.users.findById(actor.userId);
  if (!user || user.status !== "ACTIVE" || !user.emailVerified) throw new ForbiddenError();
  const permissions = await r.roles.permissionsOf(actor.userId, actor.organisationId);
  if (!permissions.has("users.manage")) throw new ForbiddenError("users.manage");
  return { permissions, roleKeys: await r.roles.roleKeysOf(actor.userId, actor.organisationId), name: user.name ?? user.firstName };
}

function firstRejectedRole(actor: ActorRef, auth: Authorised, targetUserId: string, roles: RoleRecord[]) {
  for (const role of roles) {
    const decision = evaluateRoleChange({
      actorUserId: actor.userId,
      actorPermissions: auth.permissions,
      actorRoleKeys: auth.roleKeys,
      targetUserId,
      role,
    });
    if (!decision.allowed) return { roleKey: role.key, reason: decision.reason };
  }
  return null;
}

async function sendInvitation(
  deps: IdentityDeps,
  r: IdentityRepositories,
  input: { organisationId: string; to: string; firstName: string; token: string; userId: string; actorId: string },
): Promise<boolean> {
  const organisation = await r.organisations.findById(input.organisationId);
  const sent = await deps.mailer.send(
    invitationEmail({
      to: input.to,
      firstName: input.firstName,
      organisationName: organisation?.name ?? "CertifyHub",
      url: link(deps.appUrl, ACCEPT_INVITATION_PATH, input.token),
      expiresInHours: INVITATION_TTL_HOURS,
    }),
  );
  if (!sent.ok) {
    await r.audit.record({
      action: "email.delivery_failed",
      organisationId: input.organisationId,
      actorId: input.actorId,
      entityType: "User",
      entityId: input.userId,
      metadata: { template: "invitation" },
    });
  }
  return sent.ok;
}

// --- Invite -------------------------------------------------------------------

export type InviteResult =
  | { status: "invalid"; fieldErrors: Record<string, string[] | undefined> }
  | RateLimited
  | { status: "email_in_use" }
  | { status: "unknown_role"; roleKey: string }
  | { status: "role_not_allowed"; roleKey: string; reason: RoleChangeRejection }
  | { status: "invited"; userId: string; invitationId: string; emailSent: boolean };

/**
 * Creates an INVITED user with the chosen roles and a 7-day invitation in the
 * actor's organisation. INVITED users cannot sign in, so the roles grant
 * nothing until the invitation is accepted. Every role must pass the grant
 * policy for this actor.
 */
export async function inviteUser(deps: IdentityDeps, actor: ActorRef, raw: unknown, ctx: RequestContext): Promise<InviteResult> {
  const parsed = invitationSchema.safeParse(raw);
  if (!parsed.success) return { status: "invalid", fieldErrors: parsed.error.flatten().fieldErrors };
  const { email, firstName, lastName, roleKeys } = parsed.data;

  const limited = await checkRateLimits(deps.limiter, [["invitation_create:actor", actor.userId]]);
  if (limited) return limited;

  const { token, tokenHash } = issueToken();
  const now = deps.now();
  const expiresAt = hoursFrom(now, INVITATION_TTL_HOURS);

  let outcome: InviteResult;
  try {
    outcome = await deps.store.transaction(async (r): Promise<InviteResult> => {
      const auth = await authoriseManager(r, actor);

      const roles: RoleRecord[] = [];
      for (const key of roleKeys) {
        const role = await r.roles.findByKey(key);
        if (!role) return { status: "unknown_role", roleKey: key };
        roles.push(role);
      }
      // The invitee does not exist yet, so it can't be the actor.
      const rejected = firstRejectedRole(actor, auth, "", roles);
      if (rejected) return { status: "role_not_allowed", ...rejected };

      if (await r.users.findByEmail(email)) return { status: "email_in_use" };

      const user = await r.users.create({ email, firstName, lastName, status: "INVITED", emailVerified: null });
      for (const role of roles) await r.roles.assign(user.id, role.id, actor.organisationId);
      const invitation = await r.invitations.create({
        organisationId: actor.organisationId,
        userId: user.id,
        email: user.email,
        tokenHash,
        invitedById: actor.userId,
        expiresAt,
      });

      const base = { organisationId: actor.organisationId, actorId: actor.userId, ip: ctx.ip } as const;
      await r.audit.record({
        ...base,
        action: "invitation.created",
        entityType: "Invitation",
        entityId: invitation.id,
        metadata: { invitationId: invitation.id, roleKeys: roles.map((x) => x.key), expiresAt: expiresAt.toISOString() },
      });
      for (const role of roles) {
        await r.audit.record({ ...base, action: "user.role_assigned", entityType: "User", entityId: user.id, metadata: { roleKey: role.key } });
      }
      return { status: "invited", userId: user.id, invitationId: invitation.id, emailSent: false };
    });
  } catch (error) {
    if (error instanceof EmailInUseError) return { status: "email_in_use" };
    throw error;
  }

  if (outcome.status !== "invited") return outcome;
  const emailSent = await sendInvitation(deps, deps.store.repositories, {
    organisationId: actor.organisationId,
    to: email,
    firstName,
    token,
    userId: outcome.userId,
    actorId: actor.userId,
  });
  return { ...outcome, emailSent };
}

// --- Resend -------------------------------------------------------------------

export type ResendInvitationResult =
  | RateLimited
  | { status: "not_found" }
  | { status: "role_not_allowed"; roleKey: string; reason: RoleChangeRejection }
  | { status: "resent"; invitationId: string; emailSent: boolean };

/**
 * Issues a new invitation link for an INVITED user in the actor's organisation
 * (also after expiry). The previous link stops working. The actor must be
 * allowed to grant every role the invitee holds.
 */
export async function resendInvitation(
  deps: IdentityDeps,
  actor: ActorRef,
  targetUserId: string,
  ctx: RequestContext,
): Promise<ResendInvitationResult> {
  const limited = await checkRateLimits(deps.limiter, [["invitation_create:actor", actor.userId]]);
  if (limited) return limited;

  const { token, tokenHash } = issueToken();
  const now = deps.now();
  const expiresAt = hoursFrom(now, INVITATION_TTL_HOURS);

  const outcome = await deps.store.transaction(async (r) => {
    const auth = await authoriseManager(r, actor);
    const previous = await r.invitations.findLatestPending(actor.organisationId, targetUserId);
    const user = await r.users.findById(targetUserId);
    if (!previous || !user || user.status !== "INVITED") return { status: "not_found" } as const;

    const roles: RoleRecord[] = [];
    for (const key of await r.roles.roleKeysOf(user.id, actor.organisationId)) {
      const role = await r.roles.findByKey(key);
      if (role) roles.push(role);
    }
    const rejected = firstRejectedRole(actor, auth, user.id, roles);
    if (rejected) return { status: "role_not_allowed", ...rejected } as const;

    const invitation = await r.invitations.create({
      organisationId: actor.organisationId,
      userId: user.id,
      email: user.email,
      tokenHash,
      invitedById: actor.userId,
      expiresAt,
    });
    await r.audit.record({
      action: "invitation.resent",
      organisationId: actor.organisationId,
      actorId: actor.userId,
      entityType: "Invitation",
      entityId: invitation.id,
      metadata: { invitationId: invitation.id, supersededInvitationId: previous.id, expiresAt: expiresAt.toISOString() },
      ip: ctx.ip,
    });
    return { status: "resent", invitationId: invitation.id, user } as const;
  });

  if (outcome.status !== "resent") return outcome;
  const emailSent = await sendInvitation(deps, deps.store.repositories, {
    organisationId: actor.organisationId,
    to: outcome.user.email,
    firstName: outcome.user.firstName,
    token,
    userId: outcome.user.id,
    actorId: actor.userId,
  });
  return { status: "resent", invitationId: outcome.invitationId, emailSent };
}

// --- Revoke -------------------------------------------------------------------

export async function revokeInvitation(
  deps: IdentityDeps,
  actor: ActorRef,
  invitationId: string,
  ctx: RequestContext,
): Promise<{ status: "revoked" } | { status: "not_found" }> {
  return deps.store.transaction(async (r) => {
    await authoriseManager(r, actor);
    if (!(await r.invitations.revoke(actor.organisationId, invitationId))) return { status: "not_found" } as const;
    await r.audit.record({
      action: "invitation.revoked",
      organisationId: actor.organisationId,
      actorId: actor.userId,
      entityType: "Invitation",
      entityId: invitationId,
      metadata: { invitationId },
      ip: ctx.ip,
    });
    return { status: "revoked" } as const;
  });
}

// --- Accept -------------------------------------------------------------------

export type InvitationPreview = { email: string; firstName: string; organisationName: string; expiresAt: Date };

/** What the accept page shows. Null for a malformed, unknown, used, revoked or expired token. */
export async function previewInvitation(deps: IdentityDeps, token: unknown): Promise<InvitationPreview | null> {
  if (!isWellFormedToken(token)) return null;
  const repos = deps.store.repositories;
  const invitation = await repos.invitations.findUsableByTokenHash(hashToken(token), deps.now());
  if (!invitation) return null;
  const [user, organisation] = await Promise.all([
    repos.users.findById(invitation.userId),
    repos.organisations.findById(invitation.organisationId),
  ]);
  if (!user || user.status !== "INVITED" || !organisation) return null;
  return { email: user.email, firstName: user.firstName, organisationName: organisation.name, expiresAt: invitation.expiresAt };
}

export type AcceptInvitationResult =
  | { status: "invalid"; fieldErrors: Record<string, string[] | undefined> }
  | RateLimited
  | { status: "invalid_token" }
  | { status: "accepted"; email: string };

/**
 * Sets the invitee's password, activates the account and marks the email
 * verified (the invitation link proved control of the mailbox). The token is
 * consumed atomically, so a link works once.
 */
export async function acceptInvitation(
  deps: IdentityDeps,
  token: unknown,
  raw: unknown,
  ctx: Pick<RequestContext, "ip">,
): Promise<AcceptInvitationResult> {
  const parsed = acceptInvitationSchema.safeParse(raw);
  if (!parsed.success) return { status: "invalid", fieldErrors: parsed.error.flatten().fieldErrors };

  const limited = await checkRateLimits(deps.limiter, [["invitation_accept:ip", ctx.ip]]);
  if (limited) return limited;
  if (!isWellFormedToken(token)) return { status: "invalid_token" };

  const passwordHash = await hashPassword(parsed.data.password);
  const now = deps.now();

  return deps.store.transaction(async (r): Promise<AcceptInvitationResult> => {
    const invitation: InvitationRecord | null = await r.invitations.consume(hashToken(token), now);
    if (!invitation) return { status: "invalid_token" };

    const user = await r.users.findById(invitation.userId);
    if (!user || user.status !== "INVITED" || user.email !== invitation.email) return { status: "invalid_token" };

    await r.users.setPassword(user.id, passwordHash);
    await r.users.setStatus(user.id, "ACTIVE");
    await r.users.markEmailVerified(user.id, now);
    await r.emailVerificationTokens.invalidateActive(user.id, now);

    const base = { organisationId: invitation.organisationId, actorId: user.id, ip: ctx.ip } as const;
    await r.audit.record({ ...base, action: "invitation.accepted", entityType: "Invitation", entityId: invitation.id, metadata: { invitationId: invitation.id } });
    await r.audit.record({ ...base, action: "user.status_changed", entityType: "User", entityId: user.id, metadata: { from: "INVITED", to: "ACTIVE" } });
    await r.audit.record({ ...base, action: "user.email_verified", entityType: "User", entityId: user.id, metadata: { via: "invitation" } });
    return { status: "accepted", email: user.email };
  });
}
