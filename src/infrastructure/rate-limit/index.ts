import "server-only";
import { db } from "@/infrastructure/database/client";
import { PostgresRateLimiter } from "./postgres-rate-limiter";

export { PostgresRateLimiter, bucketKey } from "./postgres-rate-limiter";

/** The application's shared limiter (one PostgreSQL table for every instance). */
export const rateLimiter = new PostgresRateLimiter(db);
