# CertifyHub — Database Design

Status: **Logical model** · 2026-12-10 · §3, §8 and, from §4, `Participant`, `NumberSequence`, `Programme` and `ProgrammeGrading` are implemented in `prisma/schema.prisma`; other sections arrive with their milestones.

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
| Participant      | id, organisationId, participantNumber, firstName, middleName, lastName, email?, phone?, gender?, dateOfBirth? (DATE), nationality? (ISO code), address?, status, nameKey, lastNameKey, searchText (derived), createdById?, updatedById?. *Later:* userId? (M3.5), photoKey? (M5), publicProfileOptOut |
| Programme        | id, organisationId, code, title, description?, provider?, startDate?, endDate?, registrationDeadline? (inclusive), completionDate? (all DATE), capacity?, deliveryMode (`IN_PERSON`/`ONLINE`/`BLENDED`), location?, selfEnrolmentEnabled, certificateValidityMonths?, status, createdById?, updatedById?. *Later:* templateId? (M5) |
| ProgrammeGrading | programmeId (PK/FK, cascade on delete), mode (`NUMERICAL`/`PASS_FAIL`), minimumScore?, maximumScore?, passingScore? (`Decimal(7,2)`), decimalPlaces (0–2), gradeBoundaries (JSONB)? (empty until M4) |
| Enrolment        | id, organisationId, enrolmentNumber, participantId, programmeId, source (`SELF`/`ADMIN`/`IMPORT`), status, registeredAt, completedAt?, importBatchId? |
| EnrolmentHistory | id, enrolmentId, previousStatus, newStatus, reason?, changedById, changedAt                                    |

**Constraints**

- `Participant @@unique([organisationId, participantNumber])`
- `Participant @@unique([organisationId, email])` — Postgres treats NULLs as distinct, so multiple participants without email are allowed. A check constraint keeps `email` lower-case, which makes the constraint case-insensitive.
- `Participant @@unique([organisationId, id])` — the target for composite foreign keys (`(organisation_id, participant_id)`), so a table can't link a participant of another organisation.
- `Participant @@unique([organisationId, userId])` — one participant record per user per organisation (M3.5).
- Check constraints on `participant`: number format `P-` + at least 6 digits, normalised phone, two-letter nationality, birth date from 1900, names not blank.
- The organisation's foreign key is `RESTRICT`: an organisation with participants can't be deleted. Deleting a user sets `created_by_id`/`updated_by_id` to null.
- `Programme @@unique([organisationId, code])`. Codes are stored upper-case (check constraint: letters, digits and hyphens, 2–20 characters), so the index ignores case.
- `Programme @@unique([organisationId, id])` — the target for the enrolments' composite foreign key (M3.3).
- Check constraints on `programme`: end date not before start date, registration deadline not after end date, capacity ≥ 1, validity 1–600 months, text not blank, and a completion date exactly when the status is `COMPLETED` or `ARCHIVED`. The organisation's foreign key is `RESTRICT`.
- `Enrolment @@unique([organisationId, enrolmentNumber])`
- **BR-004 (resolved):** a *partial* unique index, created in a raw SQL migration because Prisma can't express it:

  ```sql
  CREATE UNIQUE INDEX enrolment_active_unique
    ON enrolment (participant_id, programme_id)
    WHERE status NOT IN ('WITHDRAWN', 'CANCELLED');
  ```

  A withdrawn or cancelled participant can re-enrol; the old row stays as history.
- `ProgrammeGrading` check constraints (implemented): `PASS_FAIL` ⇒ no scores; scores present are ≥ 0, min < max and min ≤ passing ≤ max; 0–2 decimal places. A draft may leave scores empty; publishing (and editing once published) needs all three, which the application checks.

**Programme codes (implemented, M3.2).** Creating a programme or changing a code takes a transaction-level advisory lock for the organisation's codes before checking that the code is free, so two people can't take one code at the same moment. **Lock order:** actor's user row → programme codes lock → programme row.

**Participant numbers (implemented, M3.1).** `NumberSequence` has one row per organisation and kind. `P-000001` comes from a single `INSERT … ON CONFLICT DO UPDATE … RETURNING`, so the row is locked until the transaction ends and two registrations can't get the same value. The counter only goes up and never looks at existing participants: archiving (or even a missing row) can't free a number. A rolled-back registration was never given its number. Changes to names, birth dates, phones and emails take the same row lock before checking for duplicates, so two people registering the same person at once still get the warning. **Lock order:** actor's user row → `number_sequence` → participant row.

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

`before`/`after` may hold personal data. Only actions listed in `AUDIT_CHANGE_SCHEMAS` fill them (participant edits; the reason for overriding a duplicate warning), only `listEntityHistory()` reads them, and its callers remove what the reader may not see. General activity views read `metadata`, which holds identifiers and field names only.

Append-only by convention: application code only inserts, through `recordAudit(tx, event)` in the same transaction as the change. Each action has a strict metadata schema (`src/modules/audit/domain/events.ts`); unknown keys are rejected, and passwords, tokens, token hashes and secrets have no field to go in. Revoking `UPDATE`/`DELETE` on `audit_log` from the production application role is *planned (M7) and not yet in a migration*. `requestId` is nullable. Indexed on `(organisationId, at)`, `(entityType, entityId)`, `(actorId, at)`.

## 9. Indexing notes

- Search on participants: trigram index (`pg_trgm`) on `participant.search_text`, which the application fills with the normalised names, email and number, and no other personal data.
- Foreign keys always indexed.
- Dashboard counts use filtered `count(*)` on indexed status columns; add materialised summaries only when measured.

## 10. Migrations and seed

- `prisma migrate dev` locally; `prisma migrate deploy` in CI/production. Raw SQL (partial indexes, checks, grants) lives in migration files.
- Seed (`prisma/seed.ts`): one organisation, all permissions, the seven system roles with their permission bundles, one `SUPER_ADMIN` from env vars (`SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD`; skipped if unset). Idempotent: re-running changes nothing, and system-role bundles are reset to the catalogue. The three starter templates are added in M5.
- **Rolling back M3.1** (`20261215180000_m3_1_participants`): the previous application version ignores the new tables, so roll the application back and leave the schema in place. Removing it (`DROP TABLE participant, number_sequence; DROP TYPE "ParticipantStatus", "Gender"; DROP EXTENSION pg_trgm;`) destroys every participant and is only sensible before any exist.
- **Rolling back M3.2** (`20261216090000_m3_2_programmes`): as for M3.1, roll the application back and leave the schema. Removing it (`DROP TABLE programme_grading, programme; DROP TYPE "ProgrammeStatus", "DeliveryMode", "GradingMode";`) destroys every programme.
- Production: migrations and seed run from the `migrate` Docker image target, never on app startup ([DEPLOYMENT.md](DEPLOYMENT.md)).
