import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { PostgresRateLimiter, bucketKey } from "@/infrastructure/rate-limit";
import { RATE_LIMIT_POLICIES, type RateLimitPolicyName } from "@/lib/rate-limit";

const usedKeys: string[] = [];
afterAll(() => db.rateLimitBucket.deleteMany({ where: { key: { in: usedKeys } } }));

/** A unique subject per test; its bucket key is remembered for cleanup. */
function subject(policy: RateLimitPolicyName, label = "it") {
  const value = `${label}-${randomUUID()}@it.certifyhub.test`;
  usedKeys.push(bucketKey(policy, value));
  return value;
}

describe("PostgresRateLimiter", () => {
  it("allows up to the policy limit, then blocks with a retry-after", async () => {
    const limiter = new PostgresRateLimiter(db, { cleanupProbability: 0 });
    const who = subject("login:account");
    const { limit, windowSeconds } = RATE_LIMIT_POLICIES["login:account"];

    for (let i = 1; i <= limit; i++) {
      expect(await limiter.consume("login:account", who)).toMatchObject({ allowed: true, remaining: limit - i });
    }
    const blocked = await limiter.consume("login:account", who);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(windowSeconds);
  });

  it("starts a fresh window once the old one has expired", async () => {
    let now = new Date("2030-01-01T00:00:00Z");
    const limiter = new PostgresRateLimiter(db, { now: () => now, cleanupProbability: 0 });
    const who = subject("registration:account");
    const { limit, windowSeconds } = RATE_LIMIT_POLICIES["registration:account"];

    for (let i = 0; i < limit; i++) await limiter.consume("registration:account", who);
    expect((await limiter.consume("registration:account", who)).allowed).toBe(false);

    now = new Date(now.getTime() + windowSeconds * 1000);
    expect(await limiter.consume("registration:account", who)).toMatchObject({ allowed: true, remaining: limit - 1 });
  });

  it("counts concurrent attempts exactly (no lost updates)", async () => {
    const limiter = new PostgresRateLimiter(db, { cleanupProbability: 0 });
    const who = subject("login:ip");
    const { limit } = RATE_LIMIT_POLICIES["login:ip"];
    const attempts = limit + 10;

    const decisions = await Promise.all(Array.from({ length: attempts }, () => limiter.consume("login:ip", who)));

    expect(decisions.filter((d) => d.allowed)).toHaveLength(limit);
    const row = await db.rateLimitBucket.findUniqueOrThrow({ where: { key: bucketKey("login:ip", who) } });
    expect(row.count).toBe(attempts);
  });

  it("keeps policies and subjects independent, case-insensitively", async () => {
    const limiter = new PostgresRateLimiter(db, { cleanupProbability: 0 });
    const who = subject("password_reset:account");
    usedKeys.push(bucketKey("password_reset:ip", who));
    const { limit } = RATE_LIMIT_POLICIES["password_reset:account"];

    for (let i = 0; i < limit; i++) await limiter.consume("password_reset:account", who);
    expect((await limiter.consume("password_reset:account", who.toUpperCase())).allowed).toBe(false);
    expect((await limiter.consume("password_reset:ip", who)).allowed).toBe(true);
  });

  it("stores only hashed keys, never the raw subject", async () => {
    const limiter = new PostgresRateLimiter(db, { cleanupProbability: 0 });
    const who = subject("verification_resend:account", "raw-subject");
    await limiter.consume("verification_resend:account", who);
    const rows = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM rate_limit_bucket WHERE key LIKE ${"%raw-subject%"}`;
    expect(Number(rows[0].n)).toBe(0);
    expect(await db.rateLimitBucket.count({ where: { key: bucketKey("verification_resend:account", who) } })).toBe(1);
  });

  it("resets a subject's counter", async () => {
    const limiter = new PostgresRateLimiter(db, { cleanupProbability: 0 });
    const who = subject("login:account");
    for (let i = 0; i < 5; i++) await limiter.consume("login:account", who);
    await limiter.reset("login:account", who);
    expect(await limiter.consume("login:account", who)).toMatchObject({ remaining: RATE_LIMIT_POLICIES["login:account"].limit - 1 });
  });

  it("deletes expired buckets only", async () => {
    const past = new Date("2000-01-01T00:00:00Z");
    const pastLimiter = new PostgresRateLimiter(db, { now: () => past, cleanupProbability: 0 });
    const expiredSubject = subject("invitation_accept:ip");
    await pastLimiter.consume("invitation_accept:ip", expiredSubject);

    const limiter = new PostgresRateLimiter(db, { cleanupProbability: 0 });
    const liveSubject = subject("invitation_accept:ip");
    await limiter.consume("invitation_accept:ip", liveSubject);

    expect(await limiter.deleteExpired()).toBeGreaterThanOrEqual(1);
    expect(await db.rateLimitBucket.count({ where: { key: bucketKey("invitation_accept:ip", expiredSubject) } })).toBe(0);
    expect(await db.rateLimitBucket.count({ where: { key: bucketKey("invitation_accept:ip", liveSubject) } })).toBe(1);
  });
});
