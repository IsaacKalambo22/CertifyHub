import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic redirect only: no session cookie → /login.
 * This is NOT access control. Every page and Server Action re-checks
 * the session and permissions through lib/auth/dal.ts.
 */
const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

export function proxy(request: NextRequest) {
  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (!hasSession) {
    const url = new URL("/login", request.url);
    url.searchParams.set("callbackUrl", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/portal/:path*", "/account/:path*", "/account"],
};
