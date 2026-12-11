/**
 * Guard for every destructive integration-test step (migrate, seed, cleanup).
 * Integration tests only ever run against a database named exactly
 * `certifyhub_test`, configured explicitly through TEST_DATABASE_URL.
 * There is no fallback to DATABASE_URL.
 */
export const TEST_DATABASE_NAME = "certifyhub_test";

export function assertTestDatabaseUrl(raw: string | undefined): string {
  if (!raw?.trim()) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Integration tests never fall back to DATABASE_URL. " +
        `Set TEST_DATABASE_URL to a PostgreSQL URL whose database is "${TEST_DATABASE_NAME}".`,
    );
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("TEST_DATABASE_URL is not a valid URL.");
  }
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") {
    throw new Error(`TEST_DATABASE_URL must be a PostgreSQL URL (got "${url.protocol}").`);
  }

  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (database !== TEST_DATABASE_NAME) {
    throw new Error(
      `Refusing to run integration tests against database "${database}". ` +
        `TEST_DATABASE_URL must point to "${TEST_DATABASE_NAME}".`,
    );
  }
  return raw;
}

/** Second line of defence: ask the server which database the connection actually reached. */
export function assertConnectedToTestDatabase(currentDatabase: string): void {
  if (currentDatabase !== TEST_DATABASE_NAME) {
    throw new Error(
      `Connected to "${currentDatabase}" instead of "${TEST_DATABASE_NAME}". Aborting before any changes.`,
    );
  }
}
