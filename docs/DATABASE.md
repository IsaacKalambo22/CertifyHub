# CertifyHub — Database Design

Status: **Logical model** · 2026-12-10 · §3 and §8 are implemented in `prisma/schema.prisma` (migrations `20261210140400_init_identity` and `20261214090000_m2_identity_access`); other sections arrive with their milestones.

PostgreSQL is the source of truth. Prisma 7 with the `pg` driver adapter. See [ADR-002](ADR/002-postgresql-prisma.md).

## 1. Conventions

- Primary keys: `id` as `cuid2`-style text generated in the app (not sequential; safe to expose in admin URLs, never used as a public token).
- Every organisation-owned table has `organisation_id` (FK, indexed) — [ADR-005](ADR/005-organisation-scoped-data.md).
- Business identifiers are unique **per organisation**: `@@unique([organisationId, <identifier>])`.
- Timestamps: `created_at`, `updated_at` (`timestamptz`). Actor columns: `created_by_id`, `updated_by_id` where meaningful.
- Status columns are Postgres enums.
- Soft state via status (`ARCHIVED`, `REVOKED`), not deletes, for any record with history.
- Money/score values: `Decimal(7,2)`; precision for display is per programme.
- Table names `snake_case` via `@@map`; Prisma model names `PascalCase`.

## 2. Entity overview

```
Organisation ─┬─< UserRole >── User ──< Account / Session (Auth.js)
              │                   └──? Participant (link, 0..1)
              ├─< Participant ──< Enrolment >── Programme ──1 ProgrammeGrading
              │                        │             └── CertificateTemplate (+ versions)
              │                        └──< AssessmentResult ──< ResultChange
              ├─< ImportBatch ──< ImportRow
              │        └──< ImportColumnMapping
              ├─< IssuanceBatch ──< IssuanceItem ──? Certificate
              ├─< Certificate ──< CertificateVersion
              │        ├──< CertificateEvent
              │        └──? Certificate (predecessor, for reissue)
              ├─< VerificationEvent
              ├─< NumberSequence
              └─< AuditLog
Role ──< RolePermission >── Permission
```

## 3. Identity and access

Auth.js adapter tables are kept compatible with `@auth/prisma-adapter` (field names unchanged). CertifyHub-specific fields are added, not renamed.

| Model             | Key fields                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| Organisation      | id, name, slug (unique), status, settings (JSONB: public fields, numbering prefix, policies)      |
| User              | id, firstName, lastName, name (display, always "firstName lastName"; kept for Auth.js), email (unique, lower-cased), emailVerified, image, passwordHash, status (`ACTIVE`/`INVITED`/`DISABLED`), sessionVersion (int), lastLoginAt |
| Account           | Auth.js standard (provider, providerAccountId, userId, …)                                        |
| Session           | Auth.js standard (kept for adapter compatibility; see ADR-003)                                    |
| VerificationToken | Auth.js standard (identifier, token, expires)                                                     |
| PasswordResetToken| id, userId, tokenHash (unique), expiresAt, usedAt                                                 |
| EmailVerificationToken | id, userId, email (the address being verified), tokenHash (unique; the registering browser's cookie), codeHash (HMAC of the emailed code; null when the address already had an account), attempts, expiresAt, usedAt |
| Invitation        | id, organisationId, userId, email, tokenHash (unique), invitedById?, status (`PENDING`/`ACCEPTED`/`REVOKED`), expiresAt, acceptedAt? |
| Role              | id, key (unique, e.g. `CERTIFICATION_OFFICER`), name, description, isSystem                      |
| Permission        | id, key (unique, e.g. `certificates.issue`), description                                          |
| RolePermission    | roleId, permissionId — PK(roleId, permissionId)                                                   |
| UserRole          | userId, roleId, organisationId — PK(userId, roleId, organisationId)                                |

Tokens (reset, invitation, claim) are stored **hashed** (SHA-256 of 32 random bytes); the raw value only goes in the email. Email verification uses a 6-digit code, stored as an HMAC keyed with `AUTH_SECRET` because a plain hash of so few values could be reversed. Consumption is one conditional `UPDATE` (unused and unexpired), so a token works once even under concurrent requests. Issuing a new token invalidates the user's earlier unused ones (and a new invitation revokes the pending one in that organisation). The Auth.js `VerificationToken` table is not used by the application: it stores raw tokens.

`RateLimitBucket` (key = SHA-256 of `<policy>:<subject>`, windowStart, count, expiresAt) holds fixed-window counters shared by all instances; raw IPs and emails are never stored.

`User.email` is global (one login per person); membership in an organisation is via `UserRole`. Lower-casing is done by the application (login schema, seed), not by a database constraint.

**Delete behaviour (implemented, integration-tested):** deleting a user cascades to its `UserRole`, `Account`, `Session`, `PasswordResetToken`, `EmailVerificationToken` and `Invitation` rows (invitations they sent keep `invitedById = null`); deleting an organisation cascades to its `UserRole` rows but is **restricted** while `AuditLog` rows reference it; deleting a user sets `AuditLog.actorId` to null and keeps the entry.

## 4. Participants, programmes, enrolments

| Model            | Key fields                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------- |
| Participant      | id, organisationId, participantNumber, firstName, middleName, lastName, email?, phone?, gender?, dateOfBirth?, nationality?, address?, photoKey?, userId? (unique), status, publicProfileOptOut |
| Programme        | id, organisationId, code, title, description, provider, startDate, endDate, registrationDeadline, completionDate, selfEnrolmentEnabled, templateId?, certificateValidityMonths?, status |
| ProgrammeGrading | programmeId (PK/FK), mode (`NUMERICAL`/`PASS_FAIL`), minimumScore?, maximumScore?, passingScore?, decimalPlaces, gradeBoundaries (JSONB)? |
| Enrolment        | id, organisationId, enrolmentNumber, participantId, programmeId, source (`SELF`/`ADMIN`/`IMPORT`), status, registeredAt, completedAt?, importBatchId? |
| EnrolmentHistory | id, enrolmentId, previousStatus, newStatus, reason?, changedById, changedAt                                    |

**Constraints**

- `Participant @@unique([organisationId, participantNumber])`
- `Participant @@unique([organisationId, email])` — Postgres treats NULLs as distinct, so multiple participants without email are allowed.
- `Participant.userId @unique` — one participant record per user per org (revisit for multi-org in M8).
- `Programme @@unique([organisationId, code])`
- `Enrolment @@unique([organisationId, enrolmentNumber])`
- **BR-004 (resolved):** a *partial* unique index, created in a raw SQL migration because Prisma can't express it:

  ```sql
  CREATE UNIQUE INDEX enrolment_active_unique
    ON enrolment (participant_id, programme_id)
    WHERE status NOT IN ('WITHDRAWN', 'CANCELLED');
  ```

  A withdrawn or cancelled participant can re-enrol; the old row stays as history.
- `ProgrammeGrading` check constraint: `NUMERICAL` ⇒ min < max and min ≤ passing ≤ max.

## 5. Results

| Model            | Key fields                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------- |
| AssessmentResult | id, organisationId, enrolmentId (unique), score?, maxScore?, outcome (`PASS`/`FAIL`/`ABSENT`/`INCOMPLETE`), grade?, assessedAt, status (`DRAFT`/`CONFIRMED`), version, sourceImportBatchId?, enteredById, confirmedById?, confirmedAt? |
| ResultChange     | id, resultId, version, previousData (JSONB), newData (JSONB), reason, changedById, changedAt                  |

- One current `AssessmentResult` per enrolment; every change increments `version` and writes a `ResultChange` in the same transaction (BR-017).
- `outcome` for `NUMERICAL` programmes is derived by the grading policy at write time and stored, so eligibility queries are cheap; the policy is the only writer.
- Updates use optimistic locking: `UPDATE … WHERE id = $1 AND version = $2`.

## 6. Imports

| Model               | Key fields                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------- |
| ImportBatch         | id, organisationId, type (`PARTICIPANTS`/`ENROLMENTS`/`RESULTS`), programmeId?, fileKey, fileName, fileSha256, rowCount, status, options (JSONB), uploadedById, confirmedById?, idempotencyKey, summary (JSONB), timestamps |
| ImportRow           | id, batchId, rowNumber, rawData (JSONB), normalisedData (JSONB)?, status (`VALID`/`INVALID`/`DUPLICATE`/`UNMATCHED`/`COMMITTED`/`SKIPPED`/`FAILED`), errors (JSONB), targetEntityId? |
| ImportColumnMapping | batchId, sourceColumn, targetField — PK(batchId, sourceColumn)                                               |

- `ImportBatch @@unique([organisationId, idempotencyKey])` — repeated confirmation is a no-op.
- Same `fileSha256` for the same type/programme within a window → warning "this file was already imported".
- Staging rows never touch official tables until confirmation.

The separate `ResultBatch`/`ResultImportRow` from the blueprint are folded into `ImportBatch(type = RESULTS)` — one engine, one set of tables ([ADR-007](ADR/007-shared-import-engine.md)).

## 7. Certificates

| Model                      | Key fields                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| CertificateTemplate        | id, organisationId, name, status, currentVersionId                                                    |
| CertificateTemplateVersion | id, templateId, version, configuration (JSONB, Zod-validated), createdAt — immutable                  |
| IssuanceBatch              | id, organisationId, programmeId, status, preparedById, approvedById?, approvedAt?, idempotencyKey, notes |
| IssuanceItem               | id, batchId, enrolmentId, resultId, resultVersion, status, attempts, lastError?, certificateId?       |
| Certificate                | id, organisationId, certificateNumber, verificationToken, publicToken, participantId, programmeId, enrolmentId, issuanceItemId, templateVersionId, issuedAt, completionDate, expiresAt?, status, issuedById, predecessorId?, reissueReason?, revokedAt?, revokedById?, revocationReason?, snapshot (JSONB) |
| CertificateVersion         | id, certificateId, version, storageKey, sha256, byteSize, generatedAt                                 |
| CertificateEvent           | id, certificateId, type (`ISSUED`/`DOWNLOADED`/`REVOKED`/`REISSUED`/`REGENERATED`), actorId?, metadata, at |
| VerificationEvent          | id, organisationId, certificateId?, tokenHashPrefix, outcome, at, ipHash?, userAgent?                 |
| NumberSequence             | organisationId, key (e.g. `certificate:2026`), nextValue — PK(organisationId, key)                    |

**Constraints and rules**

- `Certificate @@unique([organisationId, certificateNumber])` (BR-010)
- `Certificate.verificationToken @unique`, `Certificate.publicToken @unique` — 128+ bits from `crypto.randomBytes`, base64url (BR-011, [ADR-013](ADR/013-random-verification-tokens.md)).
- `IssuanceItem @@unique([batchId, enrolmentId])`; plus a partial unique index preventing two **live** certificates for one enrolment:

  ```sql
  CREATE UNIQUE INDEX certificate_one_live_per_enrolment
    ON certificate (enrolment_id) WHERE status = 'ISSUED';
  ```

  This is the database-level guard for the concurrent-approval scenario.
- `snapshot` freezes holder name, programme title, dates, issuer and signatories at generation time; the PDF and public pages render from it, so later profile edits don't rewrite history (BR-013).
- `IssuanceItem.resultVersion` records which result version was approved; if `AssessmentResult.version` moves on, the item is invalidated (BR-020).
- Certificate rows are never deleted. Revocation and reissue are status changes + events (BR-013, BR-014).

**Numbering:** `NumberSequence` row locked with `SELECT … FOR UPDATE` inside the issuance transaction. Gaps can occur if a transaction rolls back after allocation — acceptable and documented; numbers are unique, not guaranteed gapless.

## 8. Audit

| Model    | Key fields                                                                                         |
| -------- | -------------------------------------------------------------------------------------------------- |
| AuditLog | id, organisationId, actorId?, action (e.g. `participant.updated`), entityType, entityId, before (JSONB)?, after (JSONB)?, metadata (JSONB), requestId, ip?, at |

Append-only by convention: application code only inserts, through `recordAudit(tx, event)` in the same transaction as the change. Each action has a strict metadata schema (`src/modules/audit/domain/events.ts`); unknown keys are rejected, and passwords, tokens, token hashes and secrets have no field to go in. Revoking `UPDATE`/`DELETE` on `audit_log` from the production application role is *planned (M7) and not yet in a migration*. `requestId` is nullable. Indexed on `(organisationId, at)`, `(entityType, entityId)`, `(actorId, at)`.

## 9. Indexing notes

- Search on participants: trigram index (`pg_trgm`) on `lower(first_name || ' ' || last_name)`, plus btree on email and participant number.
- Foreign keys always indexed.
- Dashboard counts use filtered `count(*)` on indexed status columns; add materialised summaries only when measured.

## 10. Migrations and seed

- `prisma migrate dev` locally; `prisma migrate deploy` in CI/production. Raw SQL (partial indexes, checks, grants) lives in migration files.
- Seed (`prisma/seed.ts`): one organisation, all permissions, the seven system roles with their permission bundles, one `SUPER_ADMIN` from env vars (`SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD`; skipped if unset). Idempotent: re-running changes nothing, and system-role bundles are reset to the catalogue. The three starter templates are added in M5.
- Production: migrations and seed run from the `migrate` Docker image target, never on app startup ([DEPLOYMENT.md](DEPLOYMENT.md)).
