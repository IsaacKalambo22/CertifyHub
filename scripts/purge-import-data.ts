/**
 * Clears the staged cell values of imports past their retention date
 * (180 days after upload, docs/SECURITY.md §5). Statuses, problems, totals and
 * the batch record stay. Safe to run repeatedly; schedule it daily (cron or
 * the platform's scheduler): `pnpm imports:purge`.
 *
 * Runs with the react-server condition so the repository's `server-only`
 * marker resolves to its empty module outside Next.js.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaImportRepository } from "../src/modules/imports/infrastructure/prisma-imports";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  const count = await db.$transaction((tx) => new PrismaImportRepository(tx).purgeExpired(new Date()));
  console.log(`Cleared the staged rows of ${count} expired import${count === 1 ? "" : "s"}.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
