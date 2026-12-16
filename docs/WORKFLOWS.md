# CertifyHub — Workflows and State Machines

Status: **Accepted** · 2026-12-10 · design; implementation starts in Milestone 2 (identity) and Milestone 3 (participants, programmes)

All transitions are enforced by domain policies on the server. Any transition not listed is rejected.

## 1. Registration and account claiming

**Self-registration**

1. Visitor submits name, email, password on `/register`.
2. Server validates, rate-limits, hashes password, creates `User(status=ACTIVE, emailVerified=null)` with the `PARTICIPANT` role (assigned server-side; never taken from the form). The user can sign in, but the participant portal is blocked until the email is verified.
3. If a `Participant` in the org has the same email and no linked user, it is **not** linked yet — linking waits for email verification (prevents claiming someone else's record by typing their email).
4. A 6-digit code is emailed (15 minutes, 5 tries, newest only). It works only in the browser that registered or in a signed-in session, so nobody can verify an account they didn't create by clicking a link. On verification: link the matching participant if one exists, otherwise create a new participant record.
   *Status (M2): registration, verification and the `PARTICIPANT` role are implemented; participant records arrive in M3, so linking/creating the participant on verification is added then.*
5. Participant can now self-enrol in eligible programmes.

**Admin-created participant**

1. Registrar creates the participant (form or import). No login account is created.
2. Optionally: "Invite to portal" → sends a claim invitation (hashed token, 7-day expiry).
3. Recipient opens the link, sets a password; `User` is created (or an existing user with that email is reused) and linked. Accepting the invitation verifies the email.

**Duplicate handling**

- Staff form (M3.1): a taken email is refused. The same name and date of birth, or the same last name and phone, shows the matching records (archived ones too) and saves nothing until staff confirm it is a different person and give a reason. A match that appeared in the meantime is shown first. Nothing is merged automatically.
- Import row with an email that matches an existing participant → flagged `DUPLICATE`, admin chooses *skip* or *update fields* (update creates an audit entry; never silent).
- Import row with email matching an existing **user** → participant is linked to that user only if the user has verified that email; no new account.

**Participant status**

```
ACTIVE ⇄ INACTIVE      ACTIVE | INACTIVE ──archive──▶ ARCHIVED ──restore──▶ ACTIVE
```

Archived records can't be edited, keep their number, email and history, and are never deleted.

## 2. Programme lifecycle

```
DRAFT ──publish──▶ PUBLISHED ──start──▶ IN_PROGRESS ──complete──▶ COMPLETED ──archive──▶ ARCHIVED
  │                    │
  └──────delete────────┘ (only if no enrolments)
```

| Transition  | Guard                                                                                  | Permission           |
| ----------- | -------------------------------------------------------------------------------------- | -------------------- |
| publish     | Grading configured and valid (from M5 also: template assigned)                         | `programmes.publish` |
| start       | Status PUBLISHED (manual, or automatic on `startDate`)                                 | `programmes.update`  |
| complete    | Status IN_PROGRESS; sets `completionDate`                                              | `programmes.update`  |
| archive     | No issuance batch in `PENDING_APPROVAL`, `APPROVED` or `PROCESSING`                    | `programmes.update`  |

Grading mode cannot change once any result exists (BR-005).

*Implemented in M3.2 (decisions of 2026-12-16):*

- **Start is manual.** The list and dashboard flag published programmes whose start date has come ("due to start"); automatic start waits for a background job.
- **Completing** records today's date (UTC) as the completion date.
- **Editing:** a draft can change everything; a published or in-progress programme everything except its code, and its grading must stay complete; completed and archived programmes are read-only. Every edit records old and new values in the audit log.
- **Deleting** needs `programmes.update` and is possible only in `DRAFT` or `PUBLISHED`. From M3.3 it also needs no enrolments (the enrolment foreign key refuses it as well). The audit entries stay.
- No step goes back: a published programme can't return to draft, and an archived one stays archived.
- Grade boundaries are configured from M4; the template guard on publish arrives with M5; the issuance-batch guard on archive with M5.

## 3. Import pipeline

```
UPLOADED → PARSING → AWAITING_REVIEW → READY → PROCESSING → COMPLETED
                │            │            │          └────→ COMPLETED_WITH_ERRORS
                └→ FAILED    └→ CANCELLED └→ CANCELLED       FAILED
```

1. **Upload** — type/size/signature checks, store file, compute SHA-256, create `ImportBatch(UPLOADED)`.
2. **Parse** — read rows, detect header row and columns → `ImportRow.rawData`.
3. **Map** — auto-suggest mappings by header name; user confirms → `ImportColumnMapping`.
4. **Validate** — per row: schema (Zod), normalisation (trim, case, dates), in-file duplicates, DB references, business rules. Store `status` + `errors` per row. Batch → `AWAITING_REVIEW`.
5. **Review** — user sees counts and row-level errors, resolves unmatched/duplicates, can download an error report. Marks batch `READY`.
6. **Confirm/Process** — with idempotency key. Valid rows are committed in chunks (default 200 rows per transaction). Each row records `COMMITTED`/`FAILED` and `targetEntityId`.
7. **Report** — totals for committed, skipped, failed; downloadable CSV of rejected rows with reasons (formula-escaped).

A partially successful import states exactly which rows were committed and which were rejected.

### Results import specifics

- Programme selected first; template generated from its grading mode (`participant_number, email, score` or `participant_number, email, outcome`, plus `assessed_at`).
- Match by participant number, then email, against **active enrolments in that programme**. Never by name.
- Row with no matching enrolment → `UNMATCHED`.
- Score outside `[min, max]` or wrong precision → `INVALID`.
- Enrolment that already has a `CONFIRMED` result → `DUPLICATE`; committing it requires the `results.update` permission and a correction reason, and creates a new version.
- Committed results are `DRAFT`. A user with `results.approve` confirms them (individually or per batch) → `CONFIRMED`.

## 4. Results and eligibility

```
(no result) ──enter/import──▶ DRAFT ──confirm──▶ CONFIRMED
                               ▲                     │
                               └──── correct ────────┘  (new version + ResultChange + reason)
```

**Grading policy (NUMERICAL)**

```
round(score, decimalPlaces)
min ≤ score ≤ max            else reject
outcome = score ≥ passingScore ? PASS : FAIL
grade   = first boundary where score ≥ boundary.min (optional)
```

**Eligibility** (computed server-side only, BR-007). An enrolment is eligible when all hold:

- Enrolment status is `COMPLETED` (or `IN_PROGRESS` with programme `COMPLETED`).
- Its result is `CONFIRMED` with outcome `PASS`.
- It has no `ISSUED` certificate.
- It is not already in an issuance batch item with status `PENDING_APPROVAL`, `APPROVED`, `GENERATING` or `ISSUED`.
- Participant status is `ACTIVE`.

## 5. Certificate issuance

### Issuance batch

```
DRAFT ──submit──▶ PENDING_APPROVAL ──approve──▶ APPROVED ──▶ PROCESSING ──▶ COMPLETED
  │                     │                                        └────────▶ COMPLETED_WITH_ERRORS
  └──cancel──▶ CANCELLED ◀──reject (with reason)
```

1. Certification officer (preparer) opens the queue, selects eligible enrolments for a programme, creates a batch (`DRAFT`), previews certificates, submits (`PENDING_APPROVAL`). Each item records `resultId` + `resultVersion`.
2. A **different** user with `certificates.issue` reviews and approves. Approval is a single conditional update (`WHERE status = 'PENDING_APPROVAL'`) — the loser of a concurrent approval gets "already approved".
3. On approval the system re-checks every item: if the result version changed or the result is no longer `CONFIRMED PASS`, that item becomes `INVALIDATED` (BR-020) and is excluded.

### Issuance item / certificate

```
ELIGIBLE → PENDING_APPROVAL → APPROVED → GENERATING → ISSUED
                                  ▲           │
                                  └─ retry ── FAILED
           (any pre-issue state) → INVALIDATED | CANCELLED
```

Per item, in order:

1. Allocate certificate number (locked sequence) and tokens; create `Certificate(status=GENERATING)` with frozen `snapshot` — in one transaction. Idempotent: if the item already has a certificate, reuse it.
2. Render HTML from template version + snapshot + QR (verification URL).
3. Chromium → PDF bytes → SHA-256.
4. Upload to storage at `certificates/<org>/<certificateId>/v1.pdf`; re-read size/checksum to verify.
5. Transaction: insert `CertificateVersion`, set certificate `ISSUED`, `issuedAt`, item `ISSUED`, write `CertificateEvent(ISSUED)` and audit.
6. Queue notification email.

Any failure in 2–4 → item `FAILED` with `lastError`, certificate stays `GENERATING` (never visible publicly as valid). Retry resumes from step 2 with the same number and tokens. The public verification page treats `GENERATING` as `NOT_FOUND`.

### Revocation

- Requires `certificates.revoke` and a reason. `ISSUED → REVOKED`, `revokedAt`, `revokedById`, event + audit. Irreversible.
- Verification and achievement pages immediately show `REVOKED`.

### Reissue

- Requires `certificates.reissue` and a reason (e.g. name correction).
- Creates a **new** certificate (new number, new tokens) with `predecessorId` → original; original becomes `REVOKED` with reason "Superseded by CH-…". Both are kept (BR-014).
- Regeneration of the *same* certificate (e.g. lost file) creates a new `CertificateVersion` only if the document must change; otherwise serve the stored original.

### Expiry

If the programme sets `certificateValidityMonths`, `expiresAt = issuedAt + n months`. `EXPIRED` is derived at read time (`ISSUED` and `now > expiresAt`) rather than by a cron job.

## 6. Verification

1. GET `/verify/[token]` → rate limit → lookup by `verificationToken`.
2. Not found or `GENERATING` → `NOT_FOUND`.
3. Derive status: `REVOKED` | `EXPIRED` | `ISSUED`.
4. Render the public allow-list from `snapshot` per organisation settings.
5. Record `VerificationEvent` (async, failure does not affect the response).

## 7. Notifications (MVP)

| Event                    | Recipient    |
| ------------------------ | ------------ |
| Email verification       | New user     |
| Password reset           | User         |
| Portal invitation/claim  | Participant  |
| Certificate issued       | Participant  |
| Batch awaiting approval  | Approvers    |

Emails are sent after the transaction commits; failures are logged and retryable, never roll back the business operation.
