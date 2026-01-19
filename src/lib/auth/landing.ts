import "server-only";
import { env } from "@/config/env";
import { identityStore } from "@/modules/identity/server";
import { isStaff } from "@/lib/permissions";
import { findOrganisationIdBySlug, resolveActor, type Actor } from "./actor";

/** Where a signed-in user starts: unverified → /verify-email, staff → admin, everyone else → participant portal. */
export function landingPath(actor: Pick<Actor, "emailVerified" | "permissions">): string {
  if (!actor.emailVerified) return "/verify-email";
  return isStaff(actor.permissions) ? "/admin/dashboard" : "/portal/dashboard";
}

/**
 * The final page after a successful sign-in. Resolved here rather than by
 * redirecting through /dashboard: Next.js follows a second redirect inside the
 * Server Action response and would leave the intermediate URL in the address bar.
 */
export async function landingPathAfterSignIn(email: string, requestedPath: string | null): Promise<string> {
  const [user, organisationId] = await Promise.all([
    identityStore.repositories.users.findByEmail(email),
    findOrganisationIdBySlug(env.ORGANISATION_SLUG),
  ]);
  const actor = user && organisationId && (await resolveActor(user.id, user.sessionVersion, organisationId));
  if (!actor) return "/dashboard";
  return actor.emailVerified && requestedPath ? requestedPath : landingPath(actor);
}
