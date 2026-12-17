# CertifyHub — Security

Status: **Accepted** · 2026-12-10

Security is part of the architecture, not a final phase. This document is the reference for reviews.

## 0. Implementation status

This document describes the target controls. The table shows what is implemented and tested as of **Milestone 2** (Identity & Access); everything else below is design, scheduled for the milestone shown.

| Control | Status |
| ------- | ------ |
| Credentials sign-in (Auth.js v5, JWT), generic login errors, timing equalisation | Implemented (M1) |
| Argon2id hashing (m=19 MiB, t=2, p=1); password length 10–128 | Implemented (M1) |
| Per-request re-validation of status, `sessionVersion` and roles (`resolveActor`) | Implemented (M1), integration-tested |
| Permission checks `requirePermission()` / `requirePermissionForPage()` | Implemented (M1) |
| Organisation-scoped role assignments | Implemented (M1), integration-tested |
| Rate limiting (Postgres-backed, per IP and per account) | Implemented for login, registration, verification resend, invitation creation/resend/acceptance (M2 Stage 3), password reset request/confirmation and password change (Stage 4); integration-tested. Per-IP limits need `CLIENT_IP_HEADER`, which production must set |
| Self-registration, email verification, invitations | Implemented (M2 Stage 3), integration-tested; admin invite screen `/admin/users/new` (Stage 5) |
| Password reset, password change, sign out everywhere, profile (`/account`) | Implemented (M2 Stage 4), integration-tested |
| `users.assign_privileged` and the no-self-escalation policy | Permission seeded and grant policy + concurrency-safe last-SUPER_ADMIN guard (M2 Stage 2); enforced by role assign/revoke and enable/disable use cases (Stage 5), integration-tested including concurrent demotion/disable |
| User administration (`/admin/users`, `/admin/roles`) | Implemented (M2 Stage 5): organisation-scoped search/filter/pagination, invite, resend/revoke invitation, assign/revoke role, enable/disable account (disabling revokes sessions and pending invitations; re-enabling an account that never set a password returns it to `INVITED`, never `ACTIVE`, and a new invitation can then be sent — also after a revoke). Managing an invitation needs the same authority as granting its roles, so an ADMIN can't resend or revoke a SUPER_ADMIN's. The only role of a user who was never invited can't be revoked, because they would vanish from the administration screens: assign another role first, or disable the account. Every mutation re-reads the actor's permissions inside its transaction; actors cannot change their own roles or status; roles are fixed (read-only, no custom roles) |
| Audit writes for identity changes | `recordAudit()` with per-event allowlisted metadata (M2 Stage 2); written by registration, verification and invitation use cases in the same transaction (Stage 3), password/account use cases (Stage 4) and user administration (Stage 5); per-user activity shown on `/admin/users/[id]` to holders of `audit.read` |
| Common-password check | Implemented (M2 Stage 6), unit-, integration- and E2E-tested: registration, invitation acceptance, password reset and password change |
| HTTP status of protected pages (307 / 403 / 404) | Implemented (M2 Stage 6) in `src/proxy.ts`, integration- and E2E-tested |
| Audit of sign-ins (success and failure) | Implemented (M2), integration-tested. Attempts stopped by a rate limit are not recorded; a failure for an unknown address is recorded without the address |
| Email verification by 6-digit code | Implemented (M2), integration- and E2E-tested; replaces the emailed link |
| HTTP security headers / CSP, `poweredByHeader: false`, `serverActions.allowedOrigins` | Planned (M7, before production) |
| `pnpm audit` in CI | Planned — CI currently runs lint, typecheck, tests, circular check, build |
| Import uploads: type/size/signature checks, XLSX zip-bomb and macro refusal, formula-safe CSV export, staged-data expiry | Implemented (M3.4), integration- and E2E-tested |
| Verification, PDF and public-page controls | Planned (M4–M6) |

## 1. Authentication

- Auth.js v5 with the Credentials provider (email + password). See [ADR-003](ADR/003-authjs-v5.md).
- Passwords hashed with **Argon2id** (`@node-rs/argon2`; memory ≥ 19 MiB, iterations ≥ 2, parallelism 1 — OWASP baseline). Minimum length 10, max 128. No composition rules. 
- **Common passwords** are refused wherever a password is set by a user, ignoring case. The list is the UK NCSC's 100,000 most common breached passwords, bundled unmodified in `data/common-passwords/` (source, licence and checksum in its README) and checked in memory: no password or hash leaves the server. It stops the most guessable choices; **it does not show that a password has never been breached**, and variations such as an added digit pass. If the file is missing, setting a password fails rather than skipping the check. The seeded administrator's password (`SEED_ADMIN_PASSWORD`) isn't checked, so choose a strong one.
- Login errors are generic ("Invalid email or password"); timing is equalised by hashing against a dummy hash when the user doesn't exist.
- **Rate limiting:** per-IP and per-account on login, registration, password reset and verification endpoints (Postgres-backed counter in MVP; Redis later if needed).
- **Email verification** is required for the portal **and** admin: an unverified user may sign in, but every page guard (`requireActorForPage`) redirects to `/verify-email` and every action guard (`requireActor`/`requirePermission`) refuses. Accepting an invitation verifies the email.
- **Email verification code:** registration emails a random 6-digit code and no link. The code is accepted only from the browser that registered (an `HttpOnly` cookie, 2 hours) or from a signed-in session. This stops **account pre-registration**: if someone registers another person's address, the owner can't verify it for them with a click, and the owner can take the account over with a password reset, which also signs the stranger out. The code lasts 15 minutes, works once, allows 5 tries, and is stored as an HMAC keyed with `AUTH_SECRET`; tries are also limited to 20 per account per day. A stranger can still ask the owner to read out the code, so the email says never to share it.
- **One-time links** (invitation, password reset): the emailed URL hits a route handler that moves the token into a 15-minute `HttpOnly`, `SameSite=Lax` cookie scoped to the page's path and redirects to a clean URL. Opening a link consumes nothing (mail scanners are harmless); the user submits a form, and the server reads the token from the cookie. Tokens never appear in page markup, client JS, history or `Referer`. These pages send `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex` and `Cache-Control: no-store`, and load no third-party resources.
- **Registration** never reveals whether an address is registered: the response and the code screen are identical (the same wrong-code answer and resend limit), and the owner of an existing account gets a notice email instead; the same Argon2 work is spent on both paths. Role (`PARTICIPANT`) and organisation are set on the server.
- **Password reset:** 32-byte random token, stored as SHA-256 hash, 30-minute expiry, single use (atomic), a new request invalidates earlier links, all sessions invalidated on success, and a "password changed" notice is emailed. The request page answers identically for every address and never claims an email was sent; the email is sent after the response (Next.js `after()`, best effort) so timing doesn't reveal whether the account exists. Only `ACTIVE` accounts get a link. A completed reset verifies an unverified address and lifts the account's sign-in lockout.
- **Password change** (`/account/security`) requires the current password, refuses reusing it, and signs out every session including the current one (approved M2 decision). **Sign out everywhere** increments `sessionVersion`.
- **Session:** JWT in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` over HTTPS). Max age **8 h for every user** (`src/lib/auth/auth.ts`); Auth.js refreshes the expiry on activity. A longer participant session is not implemented.
- **Immediate revocation:** the JWT carries `sessionVersion`. Every authenticated request (`getCurrentActor()` → `resolveActor()`, used by `requireActor()`/`requirePermission()` in `src/lib/auth/dal.ts`) re-reads the user's `status`, `sessionVersion` and roles from the DB (cached per request via `React.cache`). A user who is not `ACTIVE`, or whose `sessionVersion` no longer matches the token, is treated as signed out. Role changes take effect on the next request without a bump, because roles are re-read. Deactivation, password change/reset and sign out everywhere increment `sessionVersion`.
- Password field: the Eye/EyeOff toggle switches `type` between `password` and `text` only; `autocomplete="current-password"`/`"new-password"` stays set; the toggle is a real `<button type="button">` with `aria-label` and `aria-pressed`.

## 2. Authorisation

- Permissions are the unit of access control ([ADR-004](ADR/004-permission-based-rbac.md)). Roles are seeded bundles; code never checks a role name.
- Central catalogue in `src/lib/permissions/catalogue.ts`; the seed and the type `Permission` are generated from it.
- Every Server Action and every DAL query function calls `requirePermission(ctx, "…")` itself. Page-level checks are for UX only.
- **Status codes** for `/admin`, `/portal` and `/account` are decided in `src/proxy.ts`, because with Cache Components a page has already started a 200 response before it can check anything. Permission is checked before existence: a caller without permission gets the same 403 whether or not the record exists, and an authorised caller gets the same 404 for an unknown ID and for another organisation's. The proxy is not the access control; pages, actions and use cases still check for themselves. A unit test fails if a protected page has no matching rule in `src/lib/auth/page-rules.ts`.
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
users.manage       users.assign_privileged
settings.manage    audit.read           reports.read
```

### Default role bundles

| Role                  | Permissions                                                                   |
| --------------------- | ----------------------------------------------------------------------------- |
| SUPER_ADMIN           | all                                                                           |
| ADMIN                 | all except `users.assign_privileged`, so it cannot grant `ADMIN`/`SUPER_ADMIN` |
| PROGRAMME_MANAGER     | programmes.*, enrolments.*, participants.read, results.read, reports.read     |
| REGISTRAR             | participants.*, enrolments.*, programmes.read                                 |
| RESULTS_OFFICER       | results.read/import/update, enrolments.read, participants.read, programmes.read |
| CERTIFICATION_OFFICER | certificates.*, results.read, enrolments.read, participants.read, programmes.read |
| PARTICIPANT           | none of the above — portal access is ownership-based                          |

`results.approve` is granted to ADMIN by default, and can be assigned to a senior results officer explicitly.

## 3. Server Actions and CSRF

- Server Actions are treated as public POST endpoints: auth + permission + Zod validation in each one.
- Next.js checks the `Origin` header against the host for Server Actions; behind the reverse proxy, `serverActions.allowedOrigins` must be set explicitly to the production domain (*not yet configured; required before production, M7*).
- Auth.js provides CSRF tokens for its own routes.
- No state-changing `GET` route handlers.

## 4. Public endpoints

- `/verify/[token]` and `/credentials/[token]` look up by unique random token only; they never accept internal IDs or certificate numbers as lookup keys.
- Responses are built from an explicit allow-list DTO; never spread a DB row into a response.
- Unknown token → the same `NOT_FOUND` page, same timing profile; rate limited per IP.
- Revoked certificates always render as revoked, including on the achievement page and in OG images (BR-012).
- `noindex` on verification pages; achievement pages indexable only if the participant hasn't opted out.

## 5. File handling

*Imports implemented in M3.4* (`src/modules/imports`), integration-tested against hostile files ([tests/integration/import-files.test.ts](../tests/integration/import-files.test.ts)).

- Uploads: `.csv` and `.xlsx` only. Check extension, MIME **and** magic bytes (XLSX = ZIP `PK\x03\x04`; CSV = valid UTF-8 text with no NUL bytes, and not a ZIP). The declared type only rules files out (browsers send an empty type or `application/octet-stream` for files they don't know, so those pass to the content check). Limits: 2 MB and 1,000 rows (approved for M3), plus 50 columns; cells are cut to 1,000 characters. The Server Action body limit is 2 MB plus 64 KB of form overhead, and the upload form refuses a larger file before sending it.
- XLSX parsing: no third-party parser. A small ZIP reader (Node's `zlib`) refuses encrypted, ZIP64 and multi-disk archives; every byte inflated counts against a 32 MB budget checked while inflating (`maxOutputLength`), not taken from the archive's size fields, which stops zip bombs. Macro-enabled workbooks are refused, by content type or a `vbaProject.bin` part, even when renamed `.xlsx`. Formulas are never evaluated: a formula cell gives the value Excel saved with it, as a raw string. Only the first sheet is read.
- **The uploaded file is not stored** (approved retention): it is read in the upload request, and only its sanitised name (no folders, no control characters, at most 255 characters), size and SHA-256 are kept. There is therefore no storage key and no download of the original. (Generated documents in M5 will use private storage: random keys, never the user's filename, downloads through an authorised route issuing a short-lived (≤ 5 min) signed URL.)
- **Formula injection:** every exported CSV/XLSX cell that starts with `=`, `+`, `-`, `@`, tab or CR is prefixed with `'` (implemented for the import problem report and templates; reused by M8 reports). Imported text is stored as typed: a name or address beginning with `=` is kept as text, and neutralised again whenever exported.
- Retention (approved for M3): uploaded files are not kept. The staged rows expire 180 days after upload (`pnpm imports:purge`, to schedule daily, clears their cell values); batch metadata, row statuses, problems and totals are kept.
- Access: a batch is visible and actionable only to holders of all the permissions of its type (participants: `participants.import` + `participants.read`; enrolments: `enrolments.manage` + `participants.read` + `programmes.read`), within the organisation. Updating existing participants from a file also needs `participants.update`. Without `participants.update`, review screens and the problem report hide personal details (gender, date of birth, nationality, address). Imports create no login account and send no email.

## 6. Data protection

- Collect the minimum: no national IDs by default.
- **Participants' personal details** (gender, date of birth, nationality, address) are read from the database only for actors with `participants.update`, and are never in lists, search, the dashboard or general activity views. Auditors without that permission see that such a field changed, not its values.
- **URLs:** a participant search is usually a name or email, so it travels in a POST and a 30-minute `HttpOnly` cookie scoped to `/admin/participants`, never in the URL. Pages are addressed by random ids, and titles don't contain names.
- **Shared computers:** Next.js keeps visited pages in the document. Signing out therefore loads a new document, and the participant form starts empty each time its page is opened.
- Audit logs store before/after diffs of business fields, never passwords, hashes or tokens.
- Logs never contain raw tokens, passwords or full request bodies.
- Verification events store a hashed IP (daily-rotated salt), not the raw IP.
- Public pages show only fields the organisation has marked public.

## 7. HTTP hardening

*Planned (M7, before production). None of the following is configured yet.*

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
- CI installs with `--frozen-lockfile` and uses no repository secrets (`AUTH_SECRET` is generated per run; the Postgres service uses throwaway credentials). A dependency audit (`pnpm audit`) step is planned, not yet in CI.
- `.dockerignore` keeps `.env*` out of the Docker build context, so no env file reaches any image.

## 10. Security test checklist (per milestone)

Milestone 2 covers the items that apply to identity and access: permissions, cross-organisation access, disabled users, and invalid/expired/used tokens, with integration and browser tests. The list is repeated for each milestone's own features.

- [ ] Every action rejects anonymous callers.
- [ ] Every action rejects callers lacking the permission.
- [ ] IDOR: participant A cannot read/modify participant B via any ID in URL or form.
- [ ] Cross-org access returns not found (once a second org exists in tests).
- [ ] Disabled user's existing session is rejected on the next request.
- [ ] Preparer cannot approve own batch.
- [ ] Invalid/expired/used tokens rejected.
- [ ] Malicious uploads rejected (renamed executables, zip bomb, oversize, formula payloads).
- [ ] Exports neutralise formula injection.
