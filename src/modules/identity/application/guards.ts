import { DomainError } from "@/lib/errors";
import { SUPER_ADMIN_ROLE } from "../domain/role-grant-policy";
import type { IdentityRepositories } from "./ports";

export class LastSuperAdminError extends DomainError {
  constructor() {
    super("LAST_SUPER_ADMIN", "The organisation must keep at least one active super administrator.");
  }
}

/**
 * Call inside a transaction, before any change that removes `userId`'s
 * SUPER_ADMIN capacity in `organisationId` (revoking the role, or disabling
 * the user). It row-locks the SUPER_ADMIN role so concurrent callers
 * serialise, then counts the remaining ACTIVE holders. Under READ COMMITTED
 * the count runs after the lock is granted and therefore sees every change
 * committed by the transaction that held it before.
 *
 * Throws LastSuperAdminError when the change would leave none.
 */
export async function guardLastSuperAdmin(
  repos: Pick<IdentityRepositories, "roles" | "users">,
  organisationId: string,
  userId: string,
): Promise<void> {
  await repos.roles.lockRole(SUPER_ADMIN_ROLE);

  const user = await repos.users.findById(userId);
  if (user?.status !== "ACTIVE") return;
  const roleKeys = await repos.roles.roleKeysOf(userId, organisationId);
  if (!roleKeys.includes(SUPER_ADMIN_ROLE)) return;

  if ((await repos.roles.countActiveHolders(SUPER_ADMIN_ROLE, organisationId)) <= 1) {
    throw new LastSuperAdminError();
  }
}
