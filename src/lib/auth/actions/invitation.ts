"use server";

import { redirect } from "next/navigation";
import { clearTokenCookie, readTokenCookie, TOKEN_COOKIES } from "@/lib/auth/token-cookies";
import { getClientIp } from "@/lib/http/request-context";
import { acceptInvitation, identityDeps } from "@/modules/identity/server";
import { tooManyAttempts } from "./messages";

export type AcceptInvitationState = {
  error?: string;
  invalidLink?: boolean;
  fieldErrors?: Partial<Record<"password" | "confirmPassword", string[]>>;
};

const text = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};

/** Sets the invitee's password using the token held in the HttpOnly cookie (never a form field). */
export async function acceptInvitationAction(_prev: AcceptInvitationState, formData: FormData): Promise<AcceptInvitationState> {
  const token = await readTokenCookie(TOKEN_COOKIES.invitation);
  if (!token) return { invalidLink: true };

  const result = await acceptInvitation(
    identityDeps,
    token,
    { password: text(formData, "password"), confirmPassword: text(formData, "confirmPassword") },
    { ip: await getClientIp() },
  );

  switch (result.status) {
    case "invalid":
      return { fieldErrors: result.fieldErrors };
    case "rate_limited":
      return { error: tooManyAttempts(result.retryAfterSeconds) };
    case "invalid_token":
      await clearTokenCookie(TOKEN_COOKIES.invitation);
      return { invalidLink: true };
    case "accepted":
      await clearTokenCookie(TOKEN_COOKIES.invitation);
      redirect("/login?notice=invitation-accepted");
  }
}
