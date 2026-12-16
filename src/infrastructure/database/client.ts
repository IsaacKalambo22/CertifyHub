import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { env } from "@/config/env";

function createClient() {
  const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
  return new PrismaClient({ adapter });
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Single Prisma client per process (re-used across hot reloads in development).
 * After `prisma generate` the cached one still has the old models, so a running
 * `next dev` replaces it: the regenerated code exports a new class.
 */
const cached = globalForPrisma.prisma;
export const db = cached instanceof PrismaClient ? cached : createClient();

if (env.NODE_ENV !== "production") {
  if (cached && cached !== db) void cached.$disconnect().catch(() => undefined);
  globalForPrisma.prisma = db;
}
