# CertifyHub — Technical Architecture

Status: **Accepted for Milestone 1** · 2026-12-10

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
| Language          | TypeScript, `strict`               | Plus `noUncheckedIndexedAccess`                              |
| Package manager   | pnpm                               | Lockfile committed                                           |
| Styling           | Tailwind CSS v4                    | CSS-first config via `@theme`, `@tailwindcss/postcss`        |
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
| Tests             | Vitest, Playwright                 | Integration tests against a real Postgres                    |
| Deploy            | Docker + Dokploy                   |                                                              |

Major versions are frozen for the MVP. Upgrades go through an ADR.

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
- `proxy.ts` is used only for cheap optimistic redirects (e.g. no session cookie → `/login`). It is **not** a security boundary.
- **Cache Components is enabled.** Anything that reads the session (`cookies()`/`headers()`) must render inside `<Suspense>`. Identity reads use `React.cache` (per request), never `use cache: private`: a browser-cached actor could outlive a revoked session.
- Pages use `requirePermissionForPage()` (redirects to `/login` or `/forbidden`); actions and use cases use `requirePermission()` (throws). Both live in `src/lib/auth/dal.ts`.

Example — issuing certificates:

```
approveIssuanceBatchAction(input)
  → session = requireSession()
  → requirePermission(session, "certificates.issue")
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
│   ├── (auth)/               # /login /register /forgot-password /reset-password /verify-email
│   ├── (admin)/admin/...     # staff area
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
├── components/{ui,shared,forms,tables,layouts}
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
- No circular dependencies (checked in CI with `madge --circular`).

## 5. Cross-cutting concerns

### Request context

Every use case receives a `Ctx`:

```ts
type Ctx = {
  actor: { userId: string; permissions: ReadonlySet<Permission> } | null;
  organisationId: string;
  requestId: string;
  now: Date;
};
```

`organisationId` comes from the server session/seeded org — never from the client.

### Errors

Domain errors are typed (`DomainError` with a stable `code`). Actions map them to a `Result<T>` shape `{ ok: true, data } | { ok: false, code, message, fieldErrors? }`. Unexpected errors are logged with `requestId` and surfaced as a generic message.

### Audit

`audit.record(tx, { action, entityType, entityId, before?, after?, metadata })` is called inside the same transaction as the change, so an audit row exists iff the change committed. Secrets, tokens and password hashes are never written.

### Configuration

`src/config/env.ts` parses `process.env` with Zod at boot and fails fast. Nothing else reads `process.env`.

### Background work

MVP runs imports and PDF generation synchronously behind a bounded limit (e.g. ≤ 1,000 rows, ≤ 200 certificates per request), through a `JobRunner` interface. A worker (pg-boss on the same Postgres) can replace the in-process runner later without touching use cases. See [ADR-014](ADR/014-async-document-processing.md).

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
                                  ├── S3-compatible storage
                                  ├── Email provider
                                  └── Logs / error tracking
```

Environments: development, test, production — each with its own DB, storage bucket and secrets. Health endpoint: `GET /api/health` (DB + storage reachability). Docker image uses Next.js `output: "standalone"`; Playwright's Chromium is installed in the image (or a separate render container later).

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
