import { ForbiddenError } from "@/lib/errors";
import { evaluateRoleChange, type RoleChangeRejection } from "../domain/role-grant-policy";
import type { ActorRef } from "./deps";
import type { IdentityRepositories, RoleRecord } from "./ports";
import type { Permission } from "@/lib/permissions";

export type Manager = { permissions: Set<string>; roleKeys: string[] };

/**
 * Re-reads the actor from the database (never the caller's copy) and requires
 * an ACTIVE, verified user holding `permission` in the actor's organisation.
 * Returns everything they may do there. Every module's use cases start here.
 * With `lock`, the actor's row is locked first (inside a transaction), so a
 * concurrent change to the actor's own roles or status is serialised.
 */
export async function authoriseActor(
  r: Pick<IdentityRepositories, "users" | "roles">,
  actor: ActorRef,
  permission: Permission,
  options: { lock?: boolean; extraLockIds?: string[] } = {},
): Promise<Set<string>> {
  if (options.lock) await r.users.lockForUpdate([actor.userId, ...(options.extraLockIds ?? [])]);
  const user = await r.users.findById(actor.userId);
  if (!user || user.status !== "ACTIVE" || !user.emailVerified) throw new ForbiddenError();
  const permissions = await r.roles.permissionsOf(actor.userId, actor.organisationId);
  if (!permissions.has(permission)) throw new ForbiddenError(permission);
  return permissions;
}

/** An actor who may manage users (`users.manage`), with the roles the grant policy needs. */
export async function loadManager(
  r: IdentityRepositories,
  actor: ActorRef,
  options: { lock?: boolean; extraLockIds?: string[] } = {},
): Promise<Manager> {
  const permissions = await authoriseActor(r, actor, "users.manage", options);
  return { permissions, roleKeys: await r.roles.roleKeysOf(actor.userId, actor.organisationId) };
}

/** The first role in `roles` this actor may not grant or revoke for `targetUserId`, if any. */
export function firstRejectedRole(actor: ActorRef, manager: Manager, targetUserId: string, roles: readonly RoleRecord[]) {
  for (const role of roles) {
    const decision = evaluateRoleChange({
      actorUserId: actor.userId,
      actorPermissions: manager.permissions,
      actorRoleKeys: manager.roleKeys,
      targetUserId,
      role,
    });
    if (!decision.allowed) return { roleKey: role.key, reason: decision.reason as RoleChangeRejection };
  }
  return null;
}

export async function rolesByKeys(r: IdentityRepositories, keys: readonly string[]): Promise<RoleRecord[]> {
  const roles: RoleRecord[] = [];
  for (const key of keys) {
    const role = await r.roles.findByKey(key);
    if (role) roles.push(role);
  }
  return roles;
}
