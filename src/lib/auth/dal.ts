import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import { db } from "@/infrastructure/database/client";
import { env } from "@/config/env";
import { evaluateSession } from "@/modules/identity";
import { ForbiddenError, UnauthenticatedError } from "@/lib/errors";
import { hasPermissions, type Permission } from "@/lib/permissions";

/**
 * Data Access Layer for identity. Every page, Server Action and query that
 * needs a user goes through here. Never trust anything the browser sends.
 */
export type Actor = {
  userId: string;
  email: string;
  name: string | null;
  organisationId: string;
  permissions: ReadonlySet<Permission>;
  roles: readonly string[];
};

/** The single organisation for the MVP (ADR-005). Cached per request. */
export const getCurrentOrganisationId = cache(async (): Promise<string> => {
  const org = await db.organisation.findUnique({
    where: { slug: env.ORGANISATION_SLUG },
    select: { id: true },
  });
  if (!org) throw new Error(`Organisation "${env.ORGANISATION_SLUG}" not found. Run the seed.`);
  return org.id;
});

/** Resolves and re-validates the signed-in user. Null when not signed in or revoked. */
export const getCurrentActor = cache(async (): Promise<Actor | null> => {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;

  const organisationId = await getCurrentOrganisationId();
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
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

  if (!evaluateSession(user, session.sessionVersion).valid || !user) return null;

  const permissions = new Set<Permission>();
  for (const { role } of user.roles) {
    for (const { permission } of role.permissions) permissions.add(permission.key as Permission);
  }

  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    organisationId,
    permissions,
    roles: user.roles.map((r) => r.role.key),
  };
});

// --- Pages: redirect on failure -------------------------------------------

export async function requireActorForPage(): Promise<Actor> {
  const actor = await getCurrentActor();
  if (!actor) redirect("/login");
  return actor;
}

export async function requirePermissionForPage(...required: Permission[]): Promise<Actor> {
  const actor = await requireActorForPage();
  if (!hasPermissions(actor.permissions, ...required)) redirect("/forbidden");
  return actor;
}

// --- Server Actions / use cases: throw on failure -------------------------

export async function requireActor(): Promise<Actor> {
  const actor = await getCurrentActor();
  if (!actor) throw new UnauthenticatedError();
  return actor;
}

export async function requirePermission(...required: Permission[]): Promise<Actor> {
  const actor = await requireActor();
  const missing = required.find((p) => !actor.permissions.has(p));
  if (missing) throw new ForbiddenError(missing);
  return actor;
}
