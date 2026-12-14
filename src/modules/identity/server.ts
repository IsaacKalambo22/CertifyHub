import "server-only";
import { db } from "@/infrastructure/database/client";
import { PrismaIdentityStore } from "./infrastructure/identity-store";

/**
 * Server-only entry point of the identity module: the database-backed store.
 * Kept out of index.ts so client components can import the module's schemas
 * without pulling in Prisma.
 */
export const identityStore = new PrismaIdentityStore(db);

export type * from "./application/ports";
export { guardLastSuperAdmin, LastSuperAdminError } from "./application/guards";
