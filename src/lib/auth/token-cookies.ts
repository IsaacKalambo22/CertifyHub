import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { env } from "@/config/env";
import { isWellFormedToken } from "@/infrastructure/security/tokens";
import { PENDING_VERIFICATION_TTL_MINUTES } from "@/modules/identity";

/**
 * Emailed links carry a one-time token in the URL. The link's route handler
 * moves it into a short-lived HttpOnly cookie, scoped to the page that uses
 * it, and redirects to a clean URL. The token then never appears in page
 * markup, client JavaScript, the address bar, history or Referer headers,
 * and opening the link (e.g. by a mail scanner) consumes nothing: the user
 * must submit the page's form.
 */
export const TOKEN_COOKIES = {
  /** Not from a link: registration sets it, so that browser can enter the emailed code. */
  emailVerification: { name: "ch_email_verification", path: "/verify-email" },
  invitation: { name: "ch_invitation", path: "/accept-invitation" },
  passwordReset: { name: "ch_password_reset", path: "/reset-password" },
} as const;

type TokenCookie = (typeof TOKEN_COOKIES)[keyof typeof TOKEN_COOKIES];

const MAX_AGE_SECONDS = 15 * 60;

export const NO_LEAK_HEADERS = {
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

/** GET handler body for an emailed link: token (if well-formed) → cookie, then 303 to the clean page URL. */
export function exchangeTokenForCookie(request: Request, cookie: TokenCookie): NextResponse {
  const token = new URL(request.url).searchParams.get("token");
  const response = NextResponse.redirect(new URL(cookie.path, env.APP_URL), { status: 303, headers: NO_LEAK_HEADERS });
  if (isWellFormedToken(token)) {
    response.cookies.set(cookie.name, token, {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      // Lax, not Strict: the link is opened from a mail client (a cross-site navigation).
      sameSite: "lax",
      path: cookie.path,
      maxAge: MAX_AGE_SECONDS,
    });
  } else {
    response.cookies.set(cookie.name, "", { path: cookie.path, maxAge: 0 });
  }
  return response;
}

export async function readTokenCookie(cookie: TokenCookie): Promise<string | null> {
  const value = (await cookies()).get(cookie.name)?.value;
  return isWellFormedToken(value) ? value : null;
}

/** Server Actions only. Remembers which registration this browser may verify (see email-verification.ts). */
export async function setPendingVerificationCookie(token: string): Promise<void> {
  const { name, path } = TOKEN_COOKIES.emailVerification;
  (await cookies()).set(name, token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path,
    maxAge: PENDING_VERIFICATION_TTL_MINUTES * 60,
  });
}

/** Server Actions only (cookies can't be changed while rendering). */
export async function clearTokenCookie(cookie: TokenCookie): Promise<void> {
  (await cookies()).set(cookie.name, "", { path: cookie.path, maxAge: 0, httpOnly: true, sameSite: "lax", secure: env.NODE_ENV === "production" });
}
