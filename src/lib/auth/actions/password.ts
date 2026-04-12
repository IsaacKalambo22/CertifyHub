"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { signOut } from "@/lib/auth/auth";
import { getCurrentOrganisationId, requireActor } from "@/lib/auth/dal";
import { clearTokenCookie, readTokenCookie, TOKEN_COOKIES } from "@/lib/auth/token-cookies";
import { getClientIp } from "@/lib/http/request-context";
import { changePassword, identityDeps, requestPasswordReset, resetPassword } from "@/modules/identity/server";
import { tooManyAttempts } from "./messages";

const text = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};

// --- Forgot password ------------------------------------------------------------

export type ForgotPasswordState = {
  done?: { email: string };
  error?: string;
  fieldErrors?: Partial<Record<"email", string[]>>;
  email?: string;
};

export async function forgotPasswordAction(_prev: ForgotPasswordState, formData: FormData): Promise<ForgotPasswordState> {
  const email = text(formData, "email");
  const result = await requestPasswordReset(identityDeps, { email }, {
    organisationId: await getCurrentOrganisationId(),
    ip: await getClientIp(),
  });

  switch (result.status) {
    case "invalid":
      return { email, fieldErrors: result.fieldErrors };
    case "rate_limited":
      return { email, error: tooManyAttempts(result.retryAfterSeconds) };
    case "accepted":
      // Send after the response, so its timing doesn't reveal whether the account exists.
      if (result.deliver) after(result.deliver);
      return { done: { email: email.trim() } };
  }
}

// --- Reset password -------------------------------------------------------------

export type ResetPasswordState = {
  error?: string;
  invalidLink?: boolean;
  fieldErrors?: Partial<Record<"password" | "confirmPassword", string[]>>;
};

/** Uses the token held in the HttpOnly cookie (never a form field). */
export async function resetPasswordAction(_prev: ResetPasswordState, formData: FormData): Promise<ResetPasswordState> {
  const token = await readTokenCookie(TOKEN_COOKIES.passwordReset);
  if (!token) return { invalidLink: true };

  const result = await resetPassword(
    identityDeps,
    token,
    { password: text(formData, "password"), confirmPassword: text(formData, "confirmPassword") },
    { organisationId: await getCurrentOrganisationId(), ip: await getClientIp() },
  );

  switch (result.status) {
    case "invalid":
      return { fieldErrors: result.fieldErrors };
    case "rate_limited":
      return { error: tooManyAttempts(result.retryAfterSeconds) };
    case "invalid_token":
      await clearTokenCookie(TOKEN_COOKIES.passwordReset);
      return { invalidLink: true };
    case "reset":
      await clearTokenCookie(TOKEN_COOKIES.passwordReset);
      after(result.deliver);
      // Any session in this browser is now stale (sessionVersion changed); clear it too.
      await signOut({ redirect: false });
      redirect("/login?notice=password-reset");
  }
}

// --- Change password (signed in) ------------------------------------------------

export type ChangePasswordState = {
  error?: string;
  fieldErrors?: Partial<Record<"currentPassword" | "password" | "confirmPassword", string[]>>;
};

export async function changePasswordAction(_prev: ChangePasswordState, formData: FormData): Promise<ChangePasswordState> {
  const actor = await requireActor();
  const result = await changePassword(
    identityDeps,
    { userId: actor.userId, organisationId: actor.organisationId },
    {
      currentPassword: text(formData, "currentPassword"),
      password: text(formData, "password"),
      confirmPassword: text(formData, "confirmPassword"),
    },
    { ip: await getClientIp() },
  );

  switch (result.status) {
    case "invalid":
      return { fieldErrors: result.fieldErrors };
    case "rate_limited":
      return { error: tooManyAttempts(result.retryAfterSeconds) };
    case "changed":
      after(result.deliver);
      // Approved: a password change signs out every session, this one included.
      await signOut({ redirectTo: "/login?notice=password-changed" });
      return {};
  }
}
