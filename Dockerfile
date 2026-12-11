# syntax=docker/dockerfile:1
#
# CertifyHub production image (Next.js standalone output).
#
#   docker build -t certifyhub .                          # app image (default target: runner)
#   docker build --target migrate -t certifyhub-migrate . # one-off migrate/seed image
#
# Configuration comes only from runtime environment variables; no .env file is
# copied into any stage (see .dockerignore). Migrations never run on app startup:
# run the `migrate` image as a separate, deliberate deployment step (docs/DEPLOYMENT.md).

ARG NODE_IMAGE=node:24-alpine

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION=10.26.0
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install --global "pnpm@${PNPM_VERSION}" && npm cache clean --force
WORKDIR /app

# ---------------------------------------------------------------------------
# All dependencies (dev included): needed for prisma generate, next build and the migrate image.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# ---------------------------------------------------------------------------
FROM deps AS build
COPY . .
# src/config/env.ts validates the environment when a server module loads, and
# `next build` loads modules while collecting page data; prisma.config.ts also
# requires DATABASE_URL. These placeholders apply to these two commands only:
# they are not ENV, never reach the runner image, nothing connects to the
# placeholder database, and no prerendered page reads them. Real values are
# supplied at runtime. If a page ever needs env at build time, revisit this.
RUN export DATABASE_URL="postgresql://build:build@build.invalid:5432/build" \
           APP_URL="http://build.invalid" \
           AUTH_SECRET="build-time-placeholder-not-a-secret-000000" \
    && pnpm exec prisma generate \
    && mkdir -p public \
    && pnpm build

# ---------------------------------------------------------------------------
# Operations image: `prisma migrate deploy` (default) or `prisma db seed`.
FROM deps AS migrate
COPY prisma.config.ts tsconfig.json ./
COPY prisma ./prisma
COPY src/lib/permissions ./src/lib/permissions
COPY --from=build /app/src/generated ./src/generated
USER node
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# Application files stay root-owned (read-only for the app user);
# only the Next.js cache directory is writable.
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
RUN mkdir -p .next/cache && chown node:node .next/cache

USER node
EXPOSE 3000

# Healthy only when the app answers and the database is reachable (/api/health returns 503 otherwise).
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "server.js"]
