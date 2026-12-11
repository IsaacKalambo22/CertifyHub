# ADR-003: Auth.js (NextAuth v5) for authentication

- Status: Accepted
- Date: 2026-12-10

## Context

We need email/password login, email verification, password reset, and immediate revocation of disabled users. Auth.js's Credentials provider only supports JWT sessions, not database sessions.

## Decision

Use Auth.js v5 (pinned to `next-auth@5.0.0-beta.32`) with the Credentials provider. The user/account/session/verification-token tables keep Auth.js adapter field names, but `@auth/prisma-adapter` is **not** installed: Credentials + JWT doesn't use it, and its peer range (Prisma ≤ 6) doesn't cover Prisma 7. It is wired in only when an adapter-backed provider (OAuth, magic link) is added, after verifying Prisma 7 support. Sessions are JWTs carrying `userId` and `sessionVersion`. Every protected request re-validates the user's `status` and `sessionVersion` against the database in the DAL (`getCurrentActor()` → `resolveActor()`, behind `requireActor()`/`requirePermission()`), so deactivation, password change and role change take effect on the next request. Password hashing (Argon2id), reset tokens and rate limiting are implemented in CertifyHub, not delegated to Auth.js (hashing since M1; reset tokens and rate limiting in M2).

## Consequences

+ Standard, well-documented integration with Next.js.
+ Immediate revocation despite JWT sessions.
− One DB read per authenticated request (cached per request).
− Auth.js v5 must be pinned and its upgrade tested explicitly.
