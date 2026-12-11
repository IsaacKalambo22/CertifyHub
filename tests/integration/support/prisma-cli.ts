import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { SEED_ADMIN_EMAIL, SEED_ORG_SLUG } from "./constants";
import { assertTestDatabaseUrl } from "./test-database";

/**
 * Runs Prisma CLI commands against the test database only. DATABASE_URL is set
 * explicitly for the child process, so values in .env cannot redirect it.
 */
function run(command: string, args: string[], testDatabaseUrl: string, extraEnv: Record<string, string> = {}) {
  const url = assertTestDatabaseUrl(testDatabaseUrl);
  execFileSync(command, args, {
    stdio: "pipe",
    env: { ...process.env, ...extraEnv, DATABASE_URL: url },
  });
}

export function migrateTestDatabase(testDatabaseUrl: string): void {
  run("pnpm", ["exec", "prisma", "migrate", "deploy"], testDatabaseUrl);
}

/** The real seed script, with a throwaway admin password generated per run. */
export function seedTestDatabase(testDatabaseUrl: string): void {
  run("pnpm", ["exec", "tsx", "prisma/seed.ts"], testDatabaseUrl, {
    ORGANISATION_SLUG: SEED_ORG_SLUG,
    SEED_ADMIN_EMAIL,
    SEED_ADMIN_PASSWORD: randomBytes(24).toString("base64url"),
  });
}
