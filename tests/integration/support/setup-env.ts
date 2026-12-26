import { config } from "dotenv";
import { afterAll } from "vitest";
import { SEED_ORG_SLUG } from "./constants";
import { assertTestDatabaseUrl } from "./test-database";

// Runs in each test worker before the test file is imported, so the app's
// env parsing (src/config/env.ts) and Prisma client see the test database.
config({ quiet: true });
process.env.DATABASE_URL = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL);
// Never a real mail server: blank values win over .env.
for (const key of ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD"]) process.env[key] = "";
process.env.ORGANISATION_SLUG = SEED_ORG_SLUG;
process.env.APP_URL ??= "http://localhost:3000";
process.env.AUTH_SECRET ??= "integration-tests-only-secret-not-used-for-real-sessions";

afterAll(async () => {
  const { db } = await import("@/infrastructure/database/client");
  await db.$disconnect();
});
