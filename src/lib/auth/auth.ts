import "server-only";
import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import type {} from "next-auth/jwt";
import { env } from "@/config/env";
import { rateLimiter } from "@/infrastructure/rate-limit";
import { findOrganisationIdBySlug } from "@/lib/auth/actor";
import { getClientIpFrom } from "@/lib/http/request-context";
import { signInWithPassword } from "@/modules/identity/application/authenticate";

/** Thrown from authorize() so the login form can say "too many attempts" (same for every email). */
export class TooManySignInAttempts extends CredentialsSignin {
  code = "rate_limited";
}

declare module "next-auth" {
  interface User {
    sessionVersion?: number;
  }
  interface Session {
    sessionVersion: number;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    sv?: number;
  }
}

const EIGHT_HOURS = 8 * 60 * 60;

/**
 * Auth.js v5, Credentials provider, JWT sessions (ADR-003).
 * The JWT is only a claim: lib/auth/dal.ts re-validates it against the
 * database on every request, so disabled users lose access immediately.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt", maxAge: EIGHT_HOURS },
  pages: { signIn: "/login" },
  trustHost: true,
  logger: {
    // A wrong password is an expected outcome: a stack trace for each one would let anyone flood the log.
    error(error) {
      if (!(error instanceof CredentialsSignin)) console.error("[auth]", error);
    },
  },
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      authorize: async (credentials, request) => {
        const organisationId = await findOrganisationIdBySlug(env.ORGANISATION_SLUG);
        if (!organisationId) throw new Error("Organisation missing: run the seed");
        const result = await signInWithPassword(credentials, { organisationId, ip: getClientIpFrom(request.headers) }, rateLimiter);
        if (result.status === "rate_limited") throw new TooManySignInAttempts();
        if (result.status !== "ok") return null;
        const { user } = result;
        return { id: user.id, email: user.email, name: user.name, sessionVersion: user.sessionVersion };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.uid = user.id;
        token.sv = user.sessionVersion ?? 0;
      }
      return token;
    },
    session({ session, token }) {
      if (token.uid) session.user.id = token.uid;
      session.sessionVersion = token.sv ?? -1;
      return session;
    },
  },
});
