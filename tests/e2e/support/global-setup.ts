import { assertTestDatabaseUrl } from "../../integration/support/test-database";
import { migrateTestDatabase, seedTestDatabase } from "../../integration/support/prisma-cli";
import { removeE2eData, withTestDatabase } from "./database";
import { removeE2eEmail } from "./mailpit";

/** Migrates and seeds certifyhub_test, and clears this suite's own data before and after. */
export default async function globalSetup() {
  const url = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  await withTestDatabase(async () => undefined); // confirms the live connection before anything is changed
  migrateTestDatabase(url);
  seedTestDatabase(url);
  await removeE2eData();
  await removeE2eEmail();

  return async () => {
    await removeE2eData();
    await removeE2eEmail();
  };
}
