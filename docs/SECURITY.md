# CertifyHub — Security

Status: **Accepted** · 2026-12-10

Security is part of the architecture, not a final phase. This document is the reference for reviews.

## 1. Authentication

- Auth.js v5 with the Credentials provider (email + password). See [ADR-003](ADR/003-authjs-v5.md).
- Passwords hashed with **Argon2id** (`@node-rs/argon2`; memory ≥ 19 MiB, iterations ≥ 2, parallelism 1 — OWASP baseline). Minimum length 10, max 128, checked against a common-password list. No composition rules.
- Login errors are generic ("Invalid email or password"); timing is equalised by hashing against a dummy hash when the user doesn't exist.
- **Rate limiting:** per-IP and per-account on login, registration, password reset and verification endpoints (Postgres-backed counter in MVP; Redis later if needed).
- **Email verification** required before a self-registered participant can access the portal.
- **Password reset:** 32-byte random token, stored as SHA-256 hash, 30-minute expiry, single use, all sessions invalidated on success.
- **Session:** JWT in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Max age 8 h for staff, 7 d for participants, rolling.
- **Immediate revocation:** the JWT carries `sessionVersion`. Every authenticated request (`requireSession()` in the DAL) re-reads the user's `status` and `sessionVersion` from the DB (cached per request via `React.cache`). Deactivation, password change or role change increments `sessionVersion`, killing all existing sessions.
- Password field: the Eye/EyeOff toggle switches `type` between `password` and `text` only; `autocomplete="current-password"`/`"new-password"` stays set; the toggle is a real `<button type="button">` with `aria-label` and `aria-pressed`.

## 2. Authorisation

- Permissions are the unit of access control ([ADR-004](ADR/004-permission-based-rbac.md)). Roles are seeded bundles; code never checks a role name.
- Central catalogue in `src/lib/permissions/catalogue.ts`; the seed and the type `Permission` are generated from it.
- Every Server Action and every DAL query function calls `requirePermission(ctx, "…")` itself. Page-level checks are for UX only.
- Repository methods take `organisationId` as a required argument and include it in every `where`. No repository method exists that reads org-owned data without it.
- **Ownership checks** for participants: portal queries resolve `participantId` from the session's linked participant, never from a URL or form field.
- IDs in URLs are never trusted as proof of access: load → check org → check permission/ownership.
- Separation of duties:
  - `results.approve` and `certificates.issue` are separate permissions.
  - The batch preparer cannot approve their own issuance batch (enforced in the domain policy, tested).
  - Approvers cannot edit results inside the approval flow.

### Permission catalogue

```
participants.read  participants.create  participants.update  participants.import  participants.export
programmes.read    programmes.create    programmes.update    programmes.publish
enrolments.read    enrolments.manage
results.read       results.import       results.update       results.approve
certificates.read  certificates.review  certificates.issue   certificates.revoke  certificates.reissue
templates.manage
users.manage       settings.manage      audit.read           reports.read
```

### Default role bundles

| Role                  | Permissions                                                                   |
| --------------------- | ----------------------------------------------------------------------------- |
| SUPER_ADMIN           | all                                                                           |
| ADMIN                 | all; cannot grant or alter `SUPER_ADMIN` assignments (policy check)           |
| PROGRAMME_MANAGER     | programmes.*, enrolments.*, participants.read, results.read, reports.read     |
| REGISTRAR             | participants.*, enrolments.*, programmes.read                                 |
| RESULTS_OFFICER       | results.read/import/update, enrolments.read, participants.read, programmes.read |
| CERTIFICATION_OFFICER | certificates.*, results.read, enrolments.read, participants.read, programmes.read |
| PARTICIPANT           | none of the above — portal access is ownership-based                          |

`results.approve` is granted to ADMIN by default, and can be assigned to a senior results officer explicitly.

## 3. Server Actions and CSRF

- Server Actions are treated as public POST endpoints: auth + permission + Zod validation in each one.
- Next.js checks the `Origin` header against the host for Server Actions; behind the reverse proxy, `serverActions.allowedOrigins` is set explicitly to the production domain.
- Auth.js provides CSRF tokens for its own routes.
- No state-changing `GET` route handlers.

## 4. Public endpoints

- `/verify/[token]` and `/credentials/[token]` look up by unique random token only; they never accept internal IDs or certificate numbers as lookup keys.
- Responses are built from an explicit allow-list DTO; never spread a DB row into a response.
- Unknown token → the same `NOT_FOUND` page, same timing profile; rate limited per IP.
- Revoked certificates always render as revoked, including on the achievement page and in OG images (BR-012).
- `noindex` on verification pages; achievement pages indexable only if the participant hasn't opted out.

## 5. File handling

- Uploads: `.csv` and `.xlsx` only. Check extension, MIME **and** magic bytes (XLSX = ZIP `PK\x03\x04`; CSV = valid UTF-8 text with no NUL bytes). Configurable size limit (default 10 MB) and row limit (default 5,000).
- XLSX parsing: reject macro-enabled files, ignore formulas (read cached values only as raw strings, never as computed business values), guard against zip bombs (uncompressed size cap).
- Stored under a random key (`imports/<org>/<uuid>`), never the user's filename. Original filename kept only as metadata, sanitised.
- Buckets are private. Downloads go through an authorised route that issues a short-lived (≤ 5 min) signed URL.
- **Formula injection:** every exported CSV/XLSX cell that starts with `=`, `+`, `-`, `@`, tab or CR is prefixed with `'`.
- Retention: raw import files deleted after a configurable period (default 180 days); batch metadata and row results kept.

## 6. Data protection

- Collect the minimum: no national IDs by default.
- Audit logs store before/after diffs of business fields, never passwords, hashes or tokens.
- Logs never contain raw tokens, passwords or full request bodies.
- Verification events store a hashed IP (daily-rotated salt), not the raw IP.
- Public pages show only fields the organisation has marked public.

## 7. HTTP hardening

- HTTPS only; HSTS.
- CSP with nonces (`script-src 'self' 'nonce-…'`), `frame-ancestors 'none'`, `object-src 'none'`.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` minimal.
- `poweredByHeader: false`.

## 8. PDF rendering

- Templates are JSON configuration rendered by our own components; no admin-supplied HTML or scripts.
- All interpolated values are escaped.
- Chromium runs with JavaScript disabled for certificate pages and network access blocked except to local assets.

## 9. Secrets and environments

- Secrets only via environment variables; `.env*` ignored by git except `.env.example`.
- Separate credentials per environment. `AUTH_SECRET` ≥ 32 bytes random.
- Dependency audit (`pnpm audit`) and lockfile review in CI.

## 10. Security test checklist (per milestone)

- [ ] Every action rejects anonymous callers.
- [ ] Every action rejects callers lacking the permission.
- [ ] IDOR: participant A cannot read/modify participant B via any ID in URL or form.
- [ ] Cross-org access returns not found (once a second org exists in tests).
- [ ] Disabled user's existing session is rejected on the next request.
- [ ] Preparer cannot approve own batch.
- [ ] Invalid/expired/used tokens rejected.
- [ ] Malicious uploads rejected (renamed executables, zip bomb, oversize, formula payloads).
- [ ] Exports neutralise formula injection.
