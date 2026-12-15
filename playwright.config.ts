import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";
import { assertTestDatabaseUrl } from "./tests/integration/support/test-database";
import { BASE_URL, CLIENT_IP_HEADER, PORT } from "./tests/e2e/support/constants";

config({ quiet: true }); // local .env; CI provides the variables directly

// Same guard as the integration tests: only a database named certifyhub_test, no fallback.
const databaseUrl = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL);

/**
 * Browser tests against the production build (`pnpm build` first), run by the
 * same standalone server as the Docker image. Needs PostgreSQL and Mailpit.
 * PLAYWRIGHT_CHANNEL=chrome uses the installed Chrome, for systems where
 * Playwright no longer provides Chromium.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/support/global-setup.ts",
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env.CI,
  retries: 0, // a flaky security test is a finding, not noise
  // Generous, so a busy machine isn't reported as a broken app; a hang still fails.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [["github"], ["list"]] : [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node tests/e2e/support/start-standalone.mjs",
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: false, // never test against a server whose database is unknown
    timeout: 60_000,
    stdout: "ignore",
    stderr: "pipe",
    env: {
      DATABASE_URL: databaseUrl,
      APP_URL: BASE_URL,
      AUTH_URL: BASE_URL,
      AUTH_SECRET: randomBytes(32).toString("base64"),
      ORGANISATION_SLUG: "default",
      // Blank, so a real mail server in .env is never used by the tests.
      SMTP_HOST: "",
      SMTP_PORT: "",
      SMTP_USER: "",
      SMTP_PASSWORD: "",
      SMTP_URL: process.env.E2E_SMTP_URL ?? "smtp://localhost:1025",
      EMAIL_FROM: "CertifyHub E2E <no-reply@e2e.certifyhub.test>",
      CLIENT_IP_HEADER,
      PORT: String(PORT),
      HOSTNAME: "localhost",
    },
  },
});
