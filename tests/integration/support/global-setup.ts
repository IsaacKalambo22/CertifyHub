import { config } from "dotenv";
import { Client } from "pg";
import { FIXTURE_EMAIL_DOMAIN, FIXTURE_ORG_PREFIX } from "./constants";
import { migrateTestDatabase, seedTestDatabase } from "./prisma-cli";
import { assertConnectedToTestDatabase, assertTestDatabaseUrl } from "./test-database";

/**
 * Runs once before the integration suite:
 * 1. validate TEST_DATABASE_URL (name must be certifyhub_test),
 * 2. confirm the live connection really is certifyhub_test,
 * 3. apply migrations and the real seed,
 * 4. remove fixtures left behind by an interrupted earlier run.
 */
export default async function globalSetup() {
  config({ quiet: true }); // local .env; CI provides the variables directly
  const url = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL);

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query<{ db: string }>("SELECT current_database() AS db");
    assertConnectedToTestDatabase(rows[0].db);

    migrateTestDatabase(url);
    seedTestDatabase(url);
    await removeFixtures(client);
  } finally {
    await client.end();
  }

  return async function teardown() {
    const c = new Client({ connectionString: url });
    await c.connect();
    try {
      const { rows } = await c.query<{ db: string }>("SELECT current_database() AS db");
      assertConnectedToTestDatabase(rows[0].db);
      await removeFixtures(c);
    } finally {
      await c.end();
    }
  };
}

async function removeFixtures(client: Client) {
  const orgs = `${FIXTURE_ORG_PREFIX}%`;
  const emails = `%@${FIXTURE_EMAIL_DOMAIN}`;
  await client.query("BEGIN");
  try {
    for (const table of ["audit_log", "enrolment", "import_batch", "participant", "programme", "number_sequence"]) {
      await client.query(`DELETE FROM ${table} WHERE organisation_id IN (SELECT id FROM organisation WHERE slug LIKE $1)`, [orgs]);
    }
    await client.query(`DELETE FROM "user" WHERE email LIKE $1`, [emails]);
    await client.query(`DELETE FROM organisation WHERE slug LIKE $1`, [orgs]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
