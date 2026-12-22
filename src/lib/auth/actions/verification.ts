"use server";

import { redirect } from "next/navigation";
import { getCurrentOrganisationId } from "@/lib/auth/dal";
import { landingPath } from "@/lib/auth/landing";
import { clearTokenCookie, TOKEN_COOKIES } from "@/lib/auth/token-cookies";
import { getVerificationSubject } from "@/lib/auth/verification-subject";
import { getClientIp } from "@/lib/http/request-context";
import { confirmEmailCode, identityDeps, resendVerificationCode } from "@/modules/identity/server";
import { tooManyAttempts } from "./messages";

export type VerificationState = { message?: string; tone?: "success" | "error" };

const error = (message: string): VerificationState => ({ tone: "error", message });
const SESSION_OVER = "This page has been open too long. Sign in to continue verifying your email.";

/** Checks the emailed code for the signed-in user, or for the browser that just registered. */
export async function confirmEmailCodeAction(_prev: VerificationState, formData: FormData): Promise<VerificationState> {
  const current = await getVerificationSubject();
  if (!current) return error(SESSION_OVER);

  const result = await confirmEmailCode(identityDeps, current.subject, formData.get("code"), {
    organisationId: await getCurrentOrganisationId(),
    ip: await getClientIp(),
  });
  switch (result.status) {
    case "invalid":
      return error(result.message);
    case "incorrect":
      return error("That code is incorrect or has expired. Check the latest email, or send a new code.");
    case "no_pending":
      return error(SESSION_OVER);
    case "rate_limited":
      return error(tooManyAttempts(result.retryAfterSeconds));
    case "verified":
      await clearTokenCookie(TOKEN_COOKIES.emailVerification);
      redirect(current.actor ? landingPath({ ...current.actor, emailVerified: true }) : "/login?notice=email-verified");
  }
}

export async function resendVerificationAction(): Promise<VerificationState> {
  const current = await getVerificationSubject();
  if (!current) return error(SESSION_OVER);

  const result = await resendVerificationCode(identityDeps, current.subject, {
    organisationId: await getCurrentOrganisationId(),
    ip: await getClientIp(),
  });
  switch (result.status) {
    case "sent":
      return { tone: "success", message: `We sent a new email to ${result.email}. Earlier codes no longer work.` };
    case "already_verified":
      return { tone: "success", message: "Your email address is already verified." };
    case "no_pending":
      return error(SESSION_OVER);
    case "rate_limited":
      return error(tooManyAttempts(result.retryAfterSeconds));
    case "send_failed":
      return error("We couldn’t send the email just now. Please try again in a few minutes.");
  }
}
