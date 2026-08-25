import { exchangeTokenForCookie, TOKEN_COOKIES } from "@/lib/auth/token-cookies";

/** Target of the verification email link. Consumes nothing (see token-cookies.ts). */
export function GET(request: Request) {
  return exchangeTokenForCookie(request, TOKEN_COOKIES.emailVerification);
}
