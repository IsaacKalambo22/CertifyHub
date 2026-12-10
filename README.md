# CertifyHub

Certificate management, issuance and verification platform.

CertifyHub manages the credential lifecycle for externally delivered training: participant registration, programme enrolment, results, approval-based certificate issuance, and public verification by QR code or link.

> **Status:** Milestone 1 (engineering foundation): docs, app shell, database, authentication and permission layer in place.

## Documentation

| Document | Contents |
| --- | --- |
| [docs/PRD.md](docs/PRD.md) | Product requirements, business rules, MVP checklist |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Stack, layering, module boundaries, milestones, testing |
| [docs/DATABASE.md](docs/DATABASE.md) | Logical data model, constraints, indexes |
| [docs/SECURITY.md](docs/SECURITY.md) | Authentication, authorisation, file and HTTP security |
| [docs/WORKFLOWS.md](docs/WORKFLOWS.md) | Registration, import, results, issuance and verification flows |
| [docs/ADR/](docs/ADR/README.md) | Architecture decision records |

## Stack

Next.js 16.5 (Cache Components) · TypeScript strict · Tailwind CSS v4 · shadcn/ui · Auth.js v5 · PostgreSQL 17 · Prisma 7 · Zod · Vitest · Docker

## Getting started

Requirements: Node 24+, pnpm 10, Docker.

```bash
pnpm install
cp .env.example .env          # then set AUTH_SECRET (openssl rand -base64 32) and SEED_ADMIN_*
docker compose up -d          # Postgres on :5433, Mailpit UI on :8025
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
| `pnpm test` | Unit tests (Vitest) |

## Project layout

```
src/
  app/              routes only (admin, portal, auth, public, api)
  modules/          business modules: domain / application / queries / actions
  infrastructure/   database, security and other adapters
  lib/              auth (Auth.js + DAL), permissions, errors
  config/           validated environment
prisma/             schema, migrations, seed
docs/               product and architecture documentation
tests/unit/         Vitest unit tests
```
