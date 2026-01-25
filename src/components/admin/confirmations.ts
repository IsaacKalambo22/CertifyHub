import type { Confirmation } from "./action-form";

/** Roles that can manage other users' access; granting one is confirmed. Permission is decided by the server. */
const PRIVILEGED_ROLES = new Set(["ADMIN", "SUPER_ADMIN"]);

export const revokeRoleConfirmation = (roleName: string, email: string): Confirmation => ({
  title: `Revoke ${roleName}?`,
  description: `${email} will lose the permissions this role gives, from their next request.`,
  action: "Revoke role",
  destructive: true,
});

export const assignRoleConfirmation = (role: { key: string; name: string }, email: string): Confirmation | undefined =>
  PRIVILEGED_ROLES.has(role.key)
    ? {
        title: `Make ${email} a ${role.name}?`,
        description: "This role can manage users and their access. Assign it only to people you trust with that.",
        action: "Assign role",
      }
    : undefined;
