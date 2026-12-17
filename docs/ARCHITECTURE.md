# CertifyHub — Technical Architecture

Status: **Accepted** · 2026-12-10 · implementation notes updated 2026-12-16 (Milestone 3.2)

## 1. Style: modular monolith

One Next.js application with strictly separated domain modules. No microservices, separate API servers, Kubernetes or message brokers — they solve problems we don't have yet. Module boundaries are drawn so capabilities (PDF rendering, imports) can be extracted later. See [ADR-001](ADR/001-modular-monolith.md).

### Principles

1. Separation of concerns.
2. Dependency inversion at infrastructure boundaries (storage, email, PDF, clock, ID generation).
3. Single responsibility per use case.
4. Business rules are explicit, named and tested.
5. Validation and authorisation on the server, always.
6. Transactions for every multi-write operation.
7. Idempotency for imports and issuance.
8. Auditability.
9. Testability without a browser.
10. No abstraction without a current reason.

## 2. Stack (pinned)

| Layer             | Choice                             | Notes                                                        |
| ----------------- | ---------------------------------- | ------------------------------------------------------------ |
| Framework         | Next.js 16.5, App Router           | Cache Components on; `proxy.ts` replaces `middleware.ts`     |
| Language          | TypeScript, `strict`               |                                                              |
| Package manager   | pnpm                               | Lockfile committed                                           |
| Styling           | Tailwind CSS v4                    | CSS-first config via `@theme`, `@tailwindcss/turbopack` loader |
| Components        | shadcn/ui (+ Tailark for layouts)  | Tailark complements, never replaces, shadcn                  |
| Auth              | Auth.js (`next-auth@5.0.0-beta.32`) | Pinned exact; see [ADR-003](ADR/003-authjs-v5.md)            |
| Database          | PostgreSQL 17                      |                                                              |
| ORM               | Prisma ORM 7.10 (pinned)           | `@prisma/adapter-pg`, `prisma.config.ts`; npm `latest` is 8 RC |
| Validation        | Zod                                | Shared between forms and actions                             |
| Forms             | React Hook Form                    |                                                              |
| Tables            | TanStack Table                     | Server-side pagination/filtering                             |
| Icons             | Lucide React                       |                                                              |
| PDF               | Playwright (Chromium)              | HTML → PDF; [ADR-011](ADR/011-html-pdf-rendering.md)         |
| QR                | `qrcode`                           |                                                              |
| Spreadsheets      | ExcelJS (XLSX), Papa Parse (CSV)   |                                                              |
| Storage           | S3-compatible                      | Local service chosen in M5 (`minio/minio` image retired)     |
| Password hashing  | Argon2id (`@node-rs/argon2`)       |                                                              |
| Tests             | Vitest (unit + integration), Playwright (E2E, from M2) | Integration tests against a real Postgres       |
| Architecture checks | ESLint `no-restricted-imports`, madge | Module boundaries; no circular imports                  |
| Deploy            | Docker + Dokploy                   |                                                              |

Major versions are frozen for the MVP. Upgrades go through an ADR.

Libraries are installed in the milestone that first uses them. As of Milestone 2, React Hook Form, TanStack Table, `qrcode`, ExcelJS and Papa Parse are chosen but **not yet installed** (identity forms use React's `useActionState`). Playwright is installed for E2E tests only; PDF rendering arrives in M5.

## 3. Request flow

```
UI (Server Component / Client form)
        │
        ▼
Server Action  ── authenticate · authorise (permission) · validate (Zod)
        │
        ▼
Application use case  ── orchestrates, opens transaction, emits audit events
        │
        ▼
Domain services / policies  ── pure business rules (grading, eligibility, numbering, transitions)
        │
        ▼
Repository interfaces
        │
        ▼
Prisma repositories  ── always organisation-scoped
        │
        ▼
PostgreSQL
```

**Rules**

- Server Actions are public HTTP endpoints. Each one authenticates, checks a permission, and validates input — even if the page that renders it already did.
- Server Actions never contain business rules, never render PDFs, never decide who passed.
- Domain code (`modules/*/domain`) imports nothing from Next.js, Prisma or Auth.js. It is plain TypeScript and unit-testable.
- Reads for pages go through `queries/` functions (the Data Access Layer) that also enforce auth and return DTOs — never raw Prisma models — to components.
- Every DAL module starts with `import "server-only"`.
- `proxy.ts` chooses the HTTP status of protected pages: 307 to `/login`, 403 or 404, from the rules in `src/lib/auth/page-rules.ts`. Pages can't do it, because with Cache Components the static shell is already sent as a 200. This costs one extra session and permission lookup per page request. It is **not** a security boundary. A new protected page needs a rule there (a unit test enforces it).
- **Cache Components is enabled.** Anything that reads the session (`cookies()`/`headers()`) must render inside `<Suspense>`. Identity reads use `React.cache` (per request), never `use cache: private`: a browser-cached actor could outlive a revoked session.
- Pages use `requirePermissionForPage()` (redirects to `/login` or `/forbidden`); actions and use cases use `requireActor()` / `requirePermission()` (throw `UnauthenticatedError` / `ForbiddenError`). All live in `src/lib/auth/dal.ts`, which wraps the framework-free `resolveActor()` in `src/lib/auth/actor.ts` (re-reads status, session version and organisation-scoped roles from the database on every request).

Example — issuing certificates:

```
approveIssuanceBatchAction(input)
  → actor = await requirePermission("certificates.issue")   // authenticates + authorises
  → parsed = approveBatchSchema.parse(input)
  → approveIssuanceBatch(ctx, parsed)          // use case
       → load batch (org-scoped, FOR UPDATE)
       → policy: batch is PENDING_APPROVAL, approver ≠ preparer, results still confirmed & unchanged
       → mark APPROVED, items APPROVED          // transaction
       → audit("issuance.approved")
       → enqueue generation for items           // sync in MVP, worker later
```

## 4. Module layout

```
src/
├── app/                      # routing only: pages, layouts, route handlers
│   ├── (marketing)/          # /
│   ├── (auth)/               # /login /register /forgot-password /reset-password /verify-email /accept-invitation
│   ├── (account)/account/    # profile, password, sign out everywhere (any signed-in user)
│   ├── (admin)/admin/...     # staff area (users, roles, …)
│   ├── (portal)/portal/...   # participant area
│   ├── verify/[token]/       # public verification
│   ├── credentials/[token]/  # public achievement page
│   └── api/
│       ├── auth/[...nextauth]/
│       └── health/
├── modules/                  # business capabilities
│   ├── identity/  organisations/  participants/  programmes/  enrolments/
│   ├── imports/   results/        certificates/  verification/
│   └── notifications/  reports/   audit/
├── infrastructure/           # adapters to the outside world
│   ├── database/   storage/   pdf/   qr/   spreadsheet/   email/   security/
├── components/{ui,shared,forms,tables,layouts,marketing}
├── lib/{auth,permissions,validation,errors,constants,utils}
├── config/                   # env parsing (Zod), app constants
└── types/
```

Inside a module, created only as needed:

```
modules/<name>/
├── actions/          # "use server" — thin entry points
├── application/      # use cases + DTOs
├── domain/           # entities, policies, errors (pure)
├── infrastructure/   # Prisma repositories
├── queries/          # read-side DAL for pages
├── schemas/          # Zod schemas
└── index.ts          # the module's public contract
```

### Dependency rules

- `app/` → `modules/*/actions`, `modules/*/queries`, `components/`.
- A module imports another module **only through its `index.ts`**. No deep imports. (Enforced with ESLint `no-restricted-imports` / boundaries rules.)
- `certificates` depends on a narrow `EligibilitySource` contract exposed by `results`, not on its internals.
- `infrastructure/` implements interfaces declared by modules; modules never import a concrete SDK (S3, Playwright, email) directly.
- No circular dependencies: `pnpm check:circular` (madge, config in `.madgerc`; type-only imports ignored, generated Prisma client excluded) runs locally and in CI.

## 5. Cross-cutting concerns

### Request context

*Implemented in Milestone 2 for the identity module (`src/modules/identity/application/deps.ts`); later modules follow the same shape.*

A use case receives its dependencies, the actor and the request context separately:

```ts
type IdentityDeps = { store; mailer; limiter; appUrl: string; now: () => Date };
type ActorRef = { userId: string; organisationId: string }; // identity only
type RequestContext = { organisationId: string; ip: string | null };
```

- `organisationId` comes from the server session / seeded organisation — never from the client. Use cases scope every read and write to it.
- `ActorRef` deliberately carries no permissions: mutating use cases re-read the actor's status and permissions inside their transaction (`authoriseActor`), so a permission revoked a moment earlier can't be used. Server actions still call `requirePermission()` first as the outer check.
- `ip` comes from the configured `CLIENT_IP_HEADER` and is used for per-IP rate limits and audit rows; when unknown it is `null` and per-IP limits are skipped.
- Time comes from `deps.now()` so tests can control it. A request id is not yet propagated (`AuditLog.requestId` stays null).

### Errors

Domain errors are typed (`DomainError` with a stable `code`). Actions map them to the `ActionResult<T>` shape (`src/lib/errors`) `{ ok: true, data } | { ok: false, code, message, fieldErrors? }`. Unexpected errors are logged with `requestId` and surfaced as a generic message.

### Audit

*Implemented in Milestone 2* (`src/modules/audit`). `recordAudit(tx, { action, organisationId, actorId, entityType, entityId, metadata, before?, after?, ip })` is called inside the same transaction as the change, so an audit row exists iff the change committed. Each action has a strict, allowlisted metadata schema (`src/modules/audit/domain/events.ts`); unknown keys are rejected, and secrets, tokens and password hashes have no field to go in. `listAuditEntries()` reads entries back, organisation-scoped (used for the per-user activity history in `/admin/users/[id]`).

### Admin dashboard

`/admin/dashboard` shows a section only to people who hold the permission behind it, and only figures that exist. Milestone 2 provides users, invitations, roles, failed sign-ins and recent activity. Each later module adds its own PRD §8 figures when it ships: participants, programmes and enrolments (M3), results (M4), certificates (M5), verification (M6). A new audit action needs a sentence in `src/components/admin/activity-text.ts` (the type check enforces it).

### Participants (M3.1)

`src/modules/participants` follows the identity module: `server.ts` exports the use cases and wired dependencies, `index.ts` what client components may use. Its store builds the identity repositories on the same transaction, so the actor's permissions, the change and its audit entry are one unit. Server Actions are in `actions/`. Other modules refer to participants by id; whoever adds another way to create or edit them (imports, portal linking) goes through `createParticipant`/`updateParticipant` or takes `lockRegistry()` first.

### Programmes (M3.2)

`src/modules/programmes` has the same shape as participants: domain rules in `domain/programme.ts` (fields, lifecycle steps and their permissions, edit and delete rules, `gradingGaps`), use cases in `application/` and Server Actions in `actions/`. Each status change is one named step (`publish`, `start`, `complete`, `archive`) with its own permission; `publish` needs `programmes.publish`, the rest `programmes.update`. Enrolments reference programmes through `(organisationId, id)`, and whoever adds rules that depend on a programme's status uses `PROGRAMME_ACTIONS` and `isEditable` rather than repeating them.

### Enrolments (M3.3)

`src/modules/enrolments` has the same shape. `domain/enrolment.ts` holds the lifecycle (`ENROLMENT_ACTIONS`: where each action may start, which programme statuses allow it, whether it needs a reason), which programmes take enrolments, and the starting status. `enrolParticipants` creates staff enrolments, single or bulk; imports (M3.4) apply the same checks through the same repository and locks, and self-enrolment (M3.5) will too. One exception lives in the programmes module: starting a programme moves its `ENROLLED` enrolments to `IN_PROGRESS` in its own transaction (`startEnrolments`), because the programme row lock already serialises it. The enrol picker searches participants through a Server Action, so the search term never appears in a URL.

### Imports (M3.4)

`src/modules/imports` is the shared engine of [ADR-007](ADR/007-shared-import-engine.md). Each import type is an `ImportDefinition` (`application/definitions/`): its fields and header aliases, the permissions it needs, `validate` (checks and matches every row, reading only) and `commit` (writes rows inside the engine's transaction, checking each again under the target's locks). Participants and enrolments are defined now; results (M4) add a third definition, not a second engine. The engine (`application/commands.ts`) owns the pipeline: upload (file checks and parsing in `infrastructure/files/`, rows staged, columns suggested) → mapping (staff confirm, every row checked) → review (decisions on duplicates) → ready → run (200 rows per transaction, idempotency key, resumable after an interruption) → report. The definitions reuse the participants' and enrolments' repositories inside the import's own transaction, so an imported record follows the same rules, numbering and locks as one entered by hand. Batch pages need the permissions of the batch's type, so their page rules are staff-only and the pages and use cases check the type.

### Configuration

`src/config/env.ts` parses `process.env` with Zod when first imported and fails fast. No other application code under `src/` reads `process.env` (Auth.js reads `AUTH_SECRET`/`AUTH_URL` itself; `prisma.config.ts` and `prisma/seed.ts` read `DATABASE_URL` and seed variables). Because the parse runs when server modules load, `next build` also needs these variables; the Dockerfile supplies build-only placeholders (see [DEPLOYMENT.md](DEPLOYMENT.md)).

### Background work

MVP runs imports and PDF generation synchronously behind a bounded limit (e.g. ≤ 1,000 rows, ≤ 200 certificates per request), through a `JobRunner` interface. Imports (M3.4) run in the confirming request; a run cut short by a restart is resumed from the batch page. Clearing expired staged import data is a command (`pnpm imports:purge`) for a daily scheduler. A worker (pg-boss on the same Postgres) can replace the in-process runner later without touching use cases. See [ADR-014](ADR/014-async-document-processing.md).

## 6. Certificate engine

Pipeline: approved item → immutable data snapshot → template render (HTML from validated JSON config) → QR (verification URL) → Chromium PDF → SHA-256 → object storage → verify upload → mark `ISSUED`.

- The certificate becomes `ISSUED` only after the PDF is stored and its checksum confirmed.
- Each item progresses independently; failed items are retryable without re-approving the batch.
- Templates are versioned JSON (page size, orientation, background, borders, logo, typography, field/signature/QR positions). No admin-supplied executable HTML.
- Initial templates: classic landscape, modern corporate, minimal professional.
- A new template version never alters already-issued PDFs.

## 7. Deployment

```
Users → Reverse proxy (TLS) → CertifyHub (Next.js, standalone output)
                                  ├── PostgreSQL
                                  ├── S3-compatible storage   (Milestone 5)
                                  ├── Email provider          (Milestone 2)
                                  └── Logs / error tracking
```

Environments: development, test, production — each with its own DB and secrets (and storage bucket from M5). Health endpoint: `GET /api/health` checks **database reachability only** (`200 {status:"ok"}` / `503 {status:"degraded"}`); storage is added to it when storage exists. The production image (`Dockerfile`) is built from Next.js `output: "standalone"`, runs as a non-root user and never runs migrations on startup; a separate `migrate` image target applies migrations as a deliberate deployment step. See [DEPLOYMENT.md](DEPLOYMENT.md). Chromium for PDF rendering is added in M5 (in the image or a separate render container).

Local development uses `docker compose` for Postgres (host port **5433**, to avoid clashing with a locally installed Postgres) and Mailpit. Object storage is added in Milestone 5.

## 8. Milestones

| #  | Milestone                       | Exit criteria                                                         |
| -- | ------------------------------- | --------------------------------------------------------------------- |
| 1  | Engineering foundation          | Builds, DB connects, auth works, boundaries enforced, docs in place   |
| 2  | Identity and access             | Every role has tested access boundaries                               |
| 3  | Participants and programmes     | Individual and bulk registration and enrolment                        |
| 4  | Results processing              | Correct eligibility for both grading modes                            |
| 5  | Certification workflow          | Approved participants receive correct, durable certificates           |
| 6  | Verification and portal         | Third party can verify issued and revoked certificates                |
| 7  | Quality and production          | Release checklist passes                                              |
| 8  | SaaS preparation                | Multiple organisations with proven data isolation                     |

Rule: every milestone builds, passes lint/typecheck/tests and is reviewed before the next starts.

## 9. Testing strategy

| Level       | Scope                                                                  |
| ----------- | ---------------------------------------------------------------------- |
| Unit        | Grading, eligibility, permissions, numbering, state transitions        |
| Integration | Repositories, transactions, imports, issuance against real Postgres    |
| Component   | Forms, tables, upload/mapping flows                                    |
| E2E         | Full participant-to-certificate journey (Playwright)                   |
| Security    | Access control, IDOR, invalid tokens, upload abuse, formula injection  |
| Performance | 500+ row imports, batch issuance                                       |

**How tests run today**

| Command | What it runs |
| ------- | ------------ |
| `pnpm test:unit` | `tests/unit/**` and `src/**/*.test.ts`; no database |
| `pnpm test:integration` | `tests/integration/**` against real PostgreSQL |
| `pnpm test` | both Vitest projects |
| `pnpm test:e2e` | `tests/e2e/**` in Chromium against the standalone production build (`pnpm build` first), `certifyhub_test` and Mailpit |

Integration tests use **only** `TEST_DATABASE_URL`, which must name the database `certifyhub_test` (checked from the URL and again with `SELECT current_database()` before anything runs; there is no fallback to `DATABASE_URL`). Global setup applies migrations and runs the real seed; fixtures are marked (`*@it.certifyhub.test`, `it-*` organisation slugs) and removed after each file and at the end of the run. CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit, integration, circular-import check, build and E2E on every push and pull request to `main`.

E2E tests use the same database guard. They start their own server on port 3100, read real emails from Mailpit, and remove their fixtures (`*@e2e.certifyhub.test`) and messages before and after each run. They never retry, so a flaky test shows up. Don't run them at the same time as the integration tests: both use `certifyhub_test`.

Critical E2E scenarios (MVP gate):

1. Admin creates a programme.
2. Participant self-registers.
3. Admin imports 500 participants.
4. Duplicates are detected.
5. Participant is enrolled.
6. Admin uploads numerical results.
7. Eligibility is calculated.
8. Officer reviews an issuance batch.
9. A *different* officer approves it.
10. Correct certificates are generated.
11. Participant downloads their certificate.
12. Employer scans the QR code.
13. Employer sees `ISSUED`.
14. Admin revokes the certificate.
15. Same QR now shows `REVOKED`.
16. Admin reissues; history is preserved and linked.

Concurrency: two officers approving the same batch simultaneously produce exactly one set of certificates.
