import "server-only";
import { db } from "@/infrastructure/database/client";
import { evaluateSession } from "@/modules/identity";
import type { Permission } from "@/lib/permissions";

/**
 * The signed-in user as every page, Server Action and use case sees it:
 * re-read from the database, scoped to one organisation.
 */
export type Actor = {
  userId: string;
  email: string;
  name: string | null;
  /** False until the email address is verified. Most pages and actions require true (see dal.ts). */
  emailVerified: boolean;
  organisationId: string;
  permissions: ReadonlySet<Permission>;
  roles: readonly string[];
};

export async function findOrganisationIdBySlug(slug: string): Promise<string | null> {
  const org = await db.organisation.findUnique({ where: { slug }, select: { id: true } });
  return org?.id ?? null;
}

/**
 * Re-validates a session claim against the database. Returns null when the user
 * no longer exists, is not ACTIVE, or the token's session version is stale.
 * Permissions come only from role assignments in `organisationId`.
 *
 * Framework-free on purpose (no Auth.js / Next.js), so it is integration-tested
 * directly; lib/auth/dal.ts wraps it with the session and React.cache.
 */
export async function resolveActor(
  userId: string,
  tokenSessionVersion: number,
  organisationId: string,
): Promise<Actor | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      emailVerified: true,
      status: true,
      sessionVersion: true,
      roles: {
        where: { organisationId },
        select: {
          role: {
            select: { key: true, permissions: { select: { permission: { select: { key: true } } } } },
          },
        },
      },
    },
  });

  if (!evaluateSession(user, tokenSessionVersion).valid || !user) return null;

  const permissions = new Set<Permission>();
  for (const { role } of user.roles) {
    for (const { permission } of role.permissions) permissions.add(permission.key as Permission);
  }

  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    emailVerified: user.emailVerified !== null,
    organisationId,
    permissions,
    roles: user.roles.map((r) => r.role.key),
  };
}
