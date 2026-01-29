"use server";

import { redirect } from "next/navigation";
import { getCurrentOrganisationId, requireSignedInActor } from "@/lib/auth/dal";
import { clearTokenCookie, readTokenCookie, TOKEN_COOKIES } from "@/lib/auth/token-cookies";
import { getClientIp } from "@/lib/http/request-context";
import { confirmEmailVerification, identityDeps, resendEmailVerification } from "@/modules/identity/server";
import { tooManyAttempts } from "./messages";

/**
 * Consumes the verification token held in the HttpOnly cookie (never a form
 * field). Clearing the cookie re-renders the page, so the outcome travels in
 * the URL rather than in form state, which would be lost.
 */
export async function confirmEmailAction(): Promise<void> {
  const token = await readTokenCookie(TOKEN_COOKIES.emailVerification);
  await clearTokenCookie(TOKEN_COOKIES.emailVerification);
  if (!token) redirect("/verify-email?result=invalid");

  const outcome = await confirmEmailVerification(identityDeps, token, {
    organisationId: await getCurrentOrganisationId(),
    ip: await getClientIp(),
  });
  redirect(`/verify-email?result=${outcome.status}`);
}

export type ResendVerificationState = { message?: string; tone?: "success" | "error" };

export async function resendVerificationAction(): Promise<ResendVerificationState> {
  const actor = await requireSignedInActor();
  const result = await resendEmailVerification(identityDeps, actor.userId, {
    organisationId: actor.organisationId,
    ip: await getClientIp(),
  });

  switch (result.status) {
    case "sent":
      return { tone: "success", message: `We sent a new link to ${actor.email}. Earlier links no longer work.` };
    case "already_verified":
      return { tone: "success", message: "Your email address is already verified." };
    case "rate_limited":
      return { tone: "error", message: tooManyAttempts(result.retryAfterSeconds) };
    case "send_failed":
      return { tone: "error", message: "We couldn’t send the email just now. Please try again in a few minutes." };
  }
}
