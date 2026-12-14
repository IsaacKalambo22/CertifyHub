import "server-only";
import { createHash } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  RATE_LIMIT_POLICIES,
  decide,
  normaliseSubject,
  type RateLimitDecision,
  type RateLimitPolicyName,
  type RateLimiter,
} from "@/lib/rate-limit";

/** Bucket keys are hashed so raw IPs and email addresses never reach the table. */
export function bucketKey(policy: RateLimitPolicyName, subject: string): string {
  return createHash("sha256").update(`${policy}:${normaliseSubject(subject)}`, "utf8").digest("hex");
}

type Options = {
  /** Injectable clock for tests. */
  now?: () => Date;
  /** Chance (0..1) that a call also deletes expired buckets. */
  cleanupProbability?: number;
};

/**
 * Fixed-window limiter backed by the rate_limit_bucket table. A single
 * INSERT … ON CONFLICT DO UPDATE increments (or restarts an expired window)
 * atomically, so concurrent requests on any instance cannot under-count.
 */
export class PostgresRateLimiter implements RateLimiter {
  private readonly now: () => Date;
  private readonly cleanupProbability: number;

  constructor(
    private readonly db: PrismaClient,
    options: Options = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.cleanupProbability = options.cleanupProbability ?? 0.01;
  }

  async consume(policyName: RateLimitPolicyName, subject: string): Promise<RateLimitDecision> {
    const policy = RATE_LIMIT_POLICIES[policyName];
    const now = this.now();
    const windowEnd = new Date(now.getTime() + policy.windowSeconds * 1000);
    const key = bucketKey(policyName, subject);

    const rows = await this.db.$queryRaw<{ count: number; expires_at: Date }[]>`
      INSERT INTO rate_limit_bucket AS b (key, window_start, count, expires_at)
      VALUES (${key}, ${now}, 1, ${windowEnd})
      ON CONFLICT (key) DO UPDATE SET
        window_start = CASE WHEN b.expires_at <= ${now} THEN ${now} ELSE b.window_start END,
        count        = CASE WHEN b.expires_at <= ${now} THEN 1 ELSE b.count + 1 END,
        expires_at   = CASE WHEN b.expires_at <= ${now} THEN ${windowEnd} ELSE b.expires_at END
      RETURNING count, expires_at`;

    if (Math.random() < this.cleanupProbability) {
      // Best effort: a failed cleanup must never fail the request it rides on.
      await this.deleteExpired().catch(() => undefined);
    }

    const [row] = rows;
    return decide(row.count, policy, row.expires_at, now);
  }

  async reset(policyName: RateLimitPolicyName, subject: string): Promise<void> {
    await this.db.rateLimitBucket.deleteMany({ where: { key: bucketKey(policyName, subject) } });
  }

  /** Removes buckets whose window has ended. Returns the number removed. */
  async deleteExpired(): Promise<number> {
    const { count } = await this.db.rateLimitBucket.deleteMany({ where: { expiresAt: { lte: this.now() } } });
    return count;
  }
}
