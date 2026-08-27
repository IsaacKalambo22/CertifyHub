import "server-only";
import { cache } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import { findOrganisationIdBySlug, resolveActor, type Actor } from "./actor";
import { env } from "@/config/env";
import { EmailNotVerifiedError, ForbiddenError, UnauthenticatedError } from "@/lib/errors";
import { hasPermissions, type Permission } from "@/lib/permissions";

/**
 * Data Access Layer for identity. Every page, Server Action and query that
 * needs a user goes through here. Never trust anything the browser sends.
 */
export type { Actor };

/** The single organisation for the MVP (ADR-005). Cached per request. */
export const getCurrentOrganisationId = cache(async (): Promise<string> => {
  const id = await findOrganisationIdBySlug(env.ORGANISATION_SLUG);
  if (!id) throw new Error(`Organisation "${env.ORGANISATION_SLUG}" not found. Run the seed.`);
  return id;
});

/** Resolves and re-validates the signed-in user. Null when not signed in or revoked. */
export const getCurrentActor = cache(async (): Promise<Actor | null> => {
  // Auth.js generates random values (crypto.getRandomValues) while reading the
  // session. Under Cache Components that must happen at request time, never
  // while prerendering: io() suspends during prerender and resolves otherwise.
  await io();
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;
  return resolveActor(userId, session.sessionVersion, await getCurrentOrganisationId());
});

// --- Pages: redirect on failure -------------------------------------------

export const VERIFY_EMAIL_PAGE = "/verify-email";

/**
 * Signed in, email verification not required. Only for the pages an
 * unverified user must still reach (/verify-email).
 */
export async function requireSignedInForPage(): Promise<Actor> {
  const actor = await getCurrentActor();
  if (!actor) redirect("/login");
  return actor;
}

/** Signed in with a verified email (portal and admin). Unverified users go to /verify-email. */
export async function requireActorForPage(): Promise<Actor> {
  const actor = await requireSignedInForPage();
  if (!actor.emailVerified) redirect(VERIFY_EMAIL_PAGE);
  return actor;
}

export async function requirePermissionForPage(...required: Permission[]): Promise<Actor> {
  const actor = await requireActorForPage();
  if (!hasPermissions(actor.permissions, ...required)) redirect("/forbidden");
  return actor;
}

// --- Server Actions / use cases: throw on failure -------------------------

/** Signed in, email verification not required (e.g. resending the verification email). */
export async function requireSignedInActor(): Promise<Actor> {
  const actor = await getCurrentActor();
  if (!actor) throw new UnauthenticatedError();
  return actor;
}

/** Signed in with a verified email. */
export async function requireActor(): Promise<Actor> {
  const actor = await requireSignedInActor();
  if (!actor.emailVerified) throw new EmailNotVerifiedError();
  return actor;
}

export async function requirePermission(...required: Permission[]): Promise<Actor> {
  const actor = await requireActor();
  const missing = required.find((p) => !actor.permissions.has(p));
  if (missing) throw new ForbiddenError(missing);
  return actor;
}
