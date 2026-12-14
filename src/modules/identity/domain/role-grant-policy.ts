/**
 * Who may grant or revoke which role (approved M2 decision 1). Pure: the use
 * case loads the actor's permissions and the role's permissions inside the
 * same transaction as the change and asks this policy.
 *
 *  1. Nobody changes their own roles.
 *  2. The actor needs `users.manage`.
 *  3. ADMIN and SUPER_ADMIN additionally need `users.assign_privileged`.
 *  4. Only a SUPER_ADMIN grants or revokes SUPER_ADMIN.
 *  5. No escalation: the actor must already hold every permission the role carries.
 *
 * The "last active SUPER_ADMIN" rule needs the database and is enforced by
 * guardLastSuperAdmin (application layer) under a row lock.
 */

export const SUPER_ADMIN_ROLE = "SUPER_ADMIN";
const PRIVILEGED = new Set(["SUPER_ADMIN", "ADMIN"]);

export type RoleChangeRequest = {
  actorUserId: string;
  actorPermissions: ReadonlySet<string>;
  actorRoleKeys: readonly string[];
  targetUserId: string;
  role: { key: string; permissions: readonly string[] };
};

export type RoleChangeRejection =
  | "SELF_ROLE_CHANGE"
  | "MISSING_USERS_MANAGE"
  | "PRIVILEGED_ROLE_REQUIRES_PERMISSION"
  | "SUPER_ADMIN_ONLY"
  | "ROLE_EXCEEDS_ACTOR_PERMISSIONS";

export type RoleChangeDecision = { allowed: true } | { allowed: false; reason: RoleChangeRejection };

export function evaluateRoleChange(req: RoleChangeRequest): RoleChangeDecision {
  const deny = (reason: RoleChangeRejection): RoleChangeDecision => ({ allowed: false, reason });

  if (req.actorUserId === req.targetUserId) return deny("SELF_ROLE_CHANGE");
  if (!req.actorPermissions.has("users.manage")) return deny("MISSING_USERS_MANAGE");
  if (PRIVILEGED.has(req.role.key) && !req.actorPermissions.has("users.assign_privileged")) {
    return deny("PRIVILEGED_ROLE_REQUIRES_PERMISSION");
  }
  if (req.role.key === SUPER_ADMIN_ROLE && !req.actorRoleKeys.includes(SUPER_ADMIN_ROLE)) {
    return deny("SUPER_ADMIN_ONLY");
  }
  if (!req.role.permissions.every((p) => req.actorPermissions.has(p))) {
    return deny("ROLE_EXCEEDS_ACTOR_PERMISSIONS");
  }
  return { allowed: true };
}

/** Actors never change their own status (approved M2 decision). */
export function canChangeStatus(actorUserId: string, targetUserId: string): boolean {
  return actorUserId !== targetUserId;
}
