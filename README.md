# CertifyHub

Certificate management, issuance and verification platform.

CertifyHub manages the credential lifecycle for externally delivered training: participant registration, programme enrolment, results, approval-based certificate issuance, and public verification by QR code or link.

> **Status:** Milestone 1 (engineering foundation) complete: docs, app shell, database, authentication and permission layer, PostgreSQL integration tests, CI, production Docker image, circular-import check.
> Milestone 2 (identity and access) is implemented: registration, email verification, invitations, password recovery, sessions, and user and role administration.
> Milestone 3 is in progress: participant management (M3.1) and programmes (M3.2) are implemented; enrolments (M3.3) and CSV/XLSX imports of participants and enrolments (M3.4) are implemented and under review. Portal linking follows.
> Milestone 1.5 adds the public homepage (`/`): product presentation only; capabilities shown there are described as in development until their milestones ship.

## Documentation

| Document | Contents |
| --- | --- |
| [docs/PRD.md](docs/PRD.md) | Product requirements, business rules, MVP checklist |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Stack, layering, module boundaries, milestones, testing |
| [docs/DATABASE.md](docs/DATABASE.md) | Logical data model, constraints, indexes |
| [docs/SECURITY.md](docs/SECURITY.md) | Authentication, authorisation, file and HTTP security |
| [docs/WORKFLOWS.md](docs/WORKFLOWS.md) | Registration, import, results, issuance and verification flows |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Docker images, release procedure, health check, CI |
| [docs/ADR/](docs/ADR/README.md) | Architecture decision records |

## Stack

Next.js 16.5 (Cache Components) · TypeScript strict · Tailwind CSS v4 · shadcn/ui · Auth.js v5 · PostgreSQL 17 · Prisma 7 · Zod · Vitest · Docker

## Getting started

Requirements: Node 24+, pnpm 10, Docker.

```bash
pnpm install
cp .env.example .env          # then set AUTH_SECRET (openssl rand -base64 32) and SEED_ADMIN_*
docker compose up -d          # Postgres on :5433 (creates certifyhub + certifyhub_test), Mailpit UI on :8025
pnpm prisma migrate dev       # apply migrations + generate the client
pnpm prisma db seed           # organisation, permissions, roles, super admin
pnpm dev                      # http://localhost:3000
```

Sign in at `/login` with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`.

## Scripts

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` / `pnpm start` | Production build / server |
| `pnpm lint` | ESLint, including module-boundary rules |
| `pnpm typecheck` | Generate route types and run `tsc` |
| `pnpm test:unit` | Unit tests (Vitest), no database |
| `pnpm test:integration` | Integration tests against `certifyhub_test` (needs `docker compose up -d` and `TEST_DATABASE_URL`) |
| `pnpm test` | Both Vitest projects |
| `pnpm test:e2e` | Browser tests (Playwright) against the production build: run `pnpm build` first, needs Postgres and Mailpit. On macOS 13: `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` |
| `pnpm check:circular` | Fails on circular imports in `src/` (madge) |
| `pnpm imports:purge` | Clears the staged rows of imports older than 180 days (schedule daily) |

`certifyhub_test` is created by `docker/postgres/init` the first time the Postgres volume is initialised. If your volume predates that script, create it once: `docker compose exec postgres createdb -U certifyhub certifyhub_test`. Integration tests apply migrations and the seed to it themselves and refuse to run against any other database.

CI (`.github/workflows/ci.yml`) runs all of the above plus `prisma validate` and the build on pushes and pull requests to `main`. Deployment: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Project layout

```
src/
  app/              routes only (marketing homepage, admin, portal, auth, api)
  modules/          business modules: domain / application / queries / actions
  infrastructure/   database, security and other adapters
  lib/              auth (Auth.js + DAL), permissions, errors
  config/           validated environment
prisma/             schema, migrations, seed
docs/               product and architecture documentation
tests/unit/         Vitest unit tests
tests/integration/  Vitest integration tests (real PostgreSQL)
tests/e2e/          Playwright browser tests (production build)
data/               common-password list (NCSC), bundled into the build
Dockerfile          production image (runner) + migrate image
```
