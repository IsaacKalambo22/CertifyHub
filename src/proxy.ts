import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/config/env";
import { findOrganisationIdBySlug } from "@/lib/auth/actor";
import { decidePageAccess, type SessionClaim } from "@/lib/auth/page-access";

/**
 * Chooses the HTTP status for protected pages. With Cache Components the
 * static shell is sent (as 200) before any request-time check in a page can
 * run, so redirects, 403s and 404s have to be decided here.
 *
 * This is NOT access control: every page, Server Action and use case re-checks
 * the session and permissions through lib/auth/dal.ts.
 */
const SESSION_COOKIES = ["__Secure-authjs.session-token", "authjs.session-token"];

/** Present, possibly split into `.0`, `.1`… chunks by Auth.js. */
const sessionCookie = (request: NextRequest) =>
  SESSION_COOKIES.find((name) => request.cookies.has(name) || request.cookies.has(`${name}.0`));

async function readClaim(request: NextRequest, cookieName: string): Promise<SessionClaim> {
  const token = await getToken({ req: request, secret: env.AUTH_SECRET, cookieName, salt: cookieName });
  return token?.uid ? { userId: token.uid, sessionVersion: token.sv ?? -1 } : null;
}

/**
 * Renders an error route under the requested URL. The route supplies the
 * status (403 or 404; a status given to rewrite() is ignored), and no cache
 * may keep one user's answer for another.
 */
function renderAs(request: NextRequest, route: "/forbidden" | "/_not-found") {
  return NextResponse.rewrite(new URL(route, request.url), { headers: { "Cache-Control": "private, no-store" } });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const cookieName = sessionCookie(request);
  if (!cookieName) {
    const url = new URL("/login", request.url);
    url.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(url);
  }

  // Server Actions (POST) authorise themselves and report errors in the form.
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();

  const [claim, organisationId] = await Promise.all([
    readClaim(request, cookieName),
    findOrganisationIdBySlug(env.ORGANISATION_SLUG),
  ]);
  if (!organisationId) return NextResponse.next(); // not seeded: the page reports it

  const access = await decidePageAccess(pathname, claim, organisationId);
  switch (access.outcome) {
    case "allow":
      return NextResponse.next();
    case "redirect":
      return NextResponse.redirect(new URL(access.to, request.url));
    case "forbidden":
      return renderAs(request, "/forbidden");
    case "not_found":
      return renderAs(request, "/_not-found");
  }
}

export const config = {
  matcher: ["/admin/:path*", "/portal/:path*", "/account/:path*"],
};
