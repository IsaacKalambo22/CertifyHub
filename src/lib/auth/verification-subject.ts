import "server-only";
import { identityDeps, previewPendingVerification, type VerificationSubject } from "@/modules/identity/server";
import { getCurrentActor, type Actor } from "./dal";
import { readTokenCookie, TOKEN_COOKIES } from "./token-cookies";

export type CurrentVerification = { subject: VerificationSubject; email: string; actor: Actor | null };

/**
 * Whose address this browser may verify: the signed-in, unverified user first,
 * otherwise the account it has just registered. Null when there is neither.
 */
export async function getVerificationSubject(): Promise<CurrentVerification | null> {
  const actor = await getCurrentActor();
  if (actor && !actor.emailVerified) return { subject: { userId: actor.userId }, email: actor.email, actor };

  const pendingToken = await readTokenCookie(TOKEN_COOKIES.emailVerification);
  const pending = pendingToken && (await previewPendingVerification(identityDeps, pendingToken));
  return pending ? { subject: { pendingToken }, email: pending.email, actor: null } : null;
}
