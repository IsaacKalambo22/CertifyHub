# CertifyHub — Deployment and CI

Status: **Implemented** · updated 2026-12-15 (Milestone 2)

## 1. Images

One `Dockerfile`, two targets:

| Target | Build | Purpose |
| ------ | ----- | ------- |
| `runner` (default) | `docker build -t certifyhub .` | The application: Next.js standalone server on `node:24-alpine`, ~330 MB |
| `migrate` | `docker build --target migrate -t certifyhub-migrate .` | One-off operations: `prisma migrate deploy` (default command) and `prisma db seed` |

Stages: `base` (Node 24 + pnpm 10.26.0) → `deps` (`pnpm install --frozen-lockfile`) → `build` (`prisma generate`, `next build`) → `runner` / `migrate`.

The `runner` image:

- contains only `.next/standalone`, `.next/static` and `public` (no source, no dev dependencies, no Prisma CLI);
- includes the traced runtime files it needs: the Prisma query compiler (WASM), `@prisma/adapter-pg` + `pg`, the `@node-rs/argon2` native binary for Alpine (musl), and the common-password list (`data/common-passwords`, added by `outputFileTracingIncludes`; without it nobody can set a password);
- runs as the non-root `node` user (uid 1000); application files are root-owned and read-only, only `.next/cache` is writable;
- listens on `PORT=3000`, `HOSTNAME=0.0.0.0`; exposes only 3000;
- has a Docker `HEALTHCHECK` that calls `GET /api/health` every 30 s.

No `.env` file enters any image: `.dockerignore` excludes `.env*` (Next.js would otherwise copy a loaded `.env` into the standalone output).

**Build-time placeholders.** `src/config/env.ts` validates the environment when server modules load, and `next build` loads them while collecting page data. The `build` stage therefore sets placeholder `DATABASE_URL`, `APP_URL` and `AUTH_SECRET` for the `prisma generate` / `next build` commands only. They are not `ENV`, do not reach the `runner` image, nothing connects to the placeholder database, and no prerendered page reads them. If a page ever reads configuration at build time, this must be revisited.

## 2. Runtime configuration

Set these on the container (Dokploy: application → Environment):

| Variable | Required | Notes |
| -------- | -------- | ----- |
| `DATABASE_URL` | yes | Production database |
| `AUTH_SECRET` | yes | ≥ 32 characters; `openssl rand -base64 32`. Unique per environment |
| `APP_URL` | yes | Public base URL, e.g. `https://certify.example.org` |
| `AUTH_URL` | recommended | Same as `APP_URL` behind a reverse proxy |
| `ORGANISATION_SLUG` | no | Defaults to `default`; must match the seeded organisation |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | for email | The mail server. Port 587 (default) requires STARTTLS, 465 uses TLS. User and password go together. Wins over `SMTP_URL` |
| `SMTP_URL` | alternative | `smtp:// or `smtps://` URL with credentials, e.g. `smtps://user:pass@smtp.example.org:465`. With neither: verification and invitation emails are not sent and the app says so (it never claims success) |
| `EMAIL_FROM` | for email | Sender, at an address the mail server lets this user send from, e.g. `CertifyHub <no-reply@certify.example.org>` |
| `CLIENT_IP_HEADER` | **yes, in production** | The header your reverse proxy **sets** to the client IP (e.g. `x-real-ip`; Traefik/Dokploy: `x-forwarded-for`, of which the right-most entry is used). Only configure a header the proxy overwrites, or clients can spoof it. Unset: the app still starts, but per-IP rate limits are skipped, so one client can register accounts and trigger emails without limit (per-account limits still apply) |

The `migrate` image needs `DATABASE_URL`; for seeding also `ORGANISATION_SLUG`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`.

## 3. Release procedure

Migrations never run on application startup (several replicas starting at once must not race on schema changes, and a failed migration must stop the release before new code serves traffic).

1. Build both images from the same commit.
2. Apply migrations (Dokploy: a one-off/pre-deploy command, or a separate service run once):
   ```bash
   docker run --rm -e DATABASE_URL=... certifyhub-migrate
   ```
3. First deployment only, seed the organisation, roles, permissions and super administrator:
   ```bash
   docker run --rm -e DATABASE_URL=... -e ORGANISATION_SLUG=default \
     -e SEED_ADMIN_EMAIL=... -e SEED_ADMIN_PASSWORD=... \
     certifyhub-migrate pnpm exec prisma db seed
   ```
   Use a long random `SEED_ADMIN_PASSWORD`: the seed doesn't check it against the common-password list. The seed is idempotent; re-running it re-applies the permission catalogue and never changes an existing admin's password.
4. Deploy the `runner` image and wait for the health check to pass.

## 4. Health check

`GET /api/health` → `200 {"status":"ok","database":"ok"}` when the database answers `SELECT 1`, otherwise `503 {"status":"degraded","database":"unreachable"}`. It checks the database only (storage is added in Milestone 5). The Docker `HEALTHCHECK` marks the container unhealthy after 3 consecutive failures; point the reverse proxy / Dokploy health check at the same path.

## 5. Verifying an image locally

Against the local test database (never the development database):

```bash
docker build -t certifyhub:local .
docker run --rm -d --name certifyhub-local --network certifyhub_default -p 127.0.0.1:3100:3000 \
  -e DATABASE_URL=postgresql://certifyhub:certifyhub@postgres:5432/certifyhub_test \
  -e APP_URL=http://localhost:3100 -e AUTH_URL=http://localhost:3100 \
  -e AUTH_SECRET="$(openssl rand -base64 32)" certifyhub:local
curl http://127.0.0.1:3100/api/health
docker rm -f certifyhub-local
```

## 6. Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and every pull request targeting `main`:

checkout → pnpm (version from `packageManager`) → Node 24 with pnpm cache → per-run `AUTH_SECRET` → `pnpm install --frozen-lockfile` → `prisma validate` → `prisma generate` → `prisma migrate deploy` (CI test database) → lint → typecheck → unit tests → integration tests → circular-import check → production build → install Chromium → E2E tests against that build.

- PostgreSQL 17 and Mailpit run as service containers; PostgreSQL has the database `certifyhub_test` and throwaway credentials; CI has no development database.
- Actions are pinned to commit SHAs (checkout v7.0.1, setup-node v7.2.0, pnpm/action-setup v6.1.1).
- No repository secrets are required. Any failing step fails the job; nothing uses `continue-on-error`.
- Results: GitHub → **Actions** tab → workflow **CI** → the run for your commit or pull request. To require it before merging, add the `Lint, types, tests, build` check under Settings → Branches → branch protection for `main`.

Reproduce CI locally (with `docker compose up -d` running):

```bash
pnpm install --frozen-lockfile
pnpm exec prisma validate && pnpm exec prisma generate
pnpm lint && pnpm typecheck
pnpm test:unit && pnpm test:integration
pnpm check:circular
pnpm build
pnpm exec playwright install chromium   # once
pnpm test:e2e
```

Playwright no longer provides Chromium for macOS 13. There, skip the install and use the installed Chrome: `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e`.
