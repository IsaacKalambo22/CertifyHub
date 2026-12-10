# ADR-003: Auth.js (NextAuth v5) for authentication

- Status: Accepted
- Date: 2026-12-10

## Context

We need email/password login, email verification, password reset, and immediate revocation of disabled users. Auth.js's Credentials provider only supports JWT sessions, not database sessions.

## Decision

Use Auth.js v5 (exact version pinned) with the Credentials provider and the Prisma adapter for user/account/verification-token tables. Sessions are JWTs carrying `userId` and `sessionVersion`. Every protected request re-validates the user's `status` and `sessionVersion` against the database in the DAL (`requireSession()`), so deactivation, password change and role change take effect on the next request. Password hashing (Argon2id), reset tokens and rate limiting are implemented in CertifyHub, not delegated to Auth.js.

## Consequences

+ Standard, well-documented integration with Next.js.
+ Immediate revocation despite JWT sessions.
− One DB read per authenticated request (cached per request).
− Auth.js v5 must be pinned and its upgrade tested explicitly.
