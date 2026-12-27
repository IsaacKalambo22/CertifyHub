import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { PostgresRateLimiter } from "@/infrastructure/rate-limit";
import { RATE_LIMIT_POLICIES } from "@/lib/rate-limit";
import { signInWithPassword } from "@/modules/identity/application/authenticate";
import { createOrganisation, createUser, fixtureEmail, removeFixtures } from "./support/fixtures";

afterAll(removeFixtures);

const PASSWORD = "correct horse battery staple";
const limiter = new PostgresRateLimiter(db, { cleanupProbability: 0 });
const ACCOUNT_LIMIT = RATE_LIMIT_POLICIES["login:account"].limit;

let ctx: { organisationId: string; ip: string | null };
beforeAll(async () => {
  ctx = { organisationId: (await createOrganisation()).id, ip: null };
});

describe("signInWithPassword", () => {
  it("audits successes and failures, known address or not, without storing the address", async () => {
    const organisationId = (await createOrganisation()).id;
    const user = await createUser({ password: PASSWORD });
    const ghost = fixtureEmail("ghost");
    const at = { organisationId, ip: "203.0.113.9" };
    await signInWithPassword({ email: user.email, password: PASSWORD }, at, limiter);
    await signInWithPassword({ email: user.email, password: "wrong" }, at, limiter);
    await signInWithPassword({ email: ghost, password: "wrong" }, at, limiter);

    const rows = await db.auditLog.findMany({ where: { organisationId }, orderBy: { at: "asc" } });
    expect(rows.map((r) => [r.action, r.actorId, r.entityId, r.ip])).toEqual([
      ["user.signed_in", user.id, user.id, "203.0.113.9"],
      ["user.sign_in_failed", null, user.id, "203.0.113.9"],
      ["user.sign_in_failed", null, null, "203.0.113.9"],
    ]);
    expect(JSON.stringify(rows)).not.toContain(ghost);
  });

  it("signs in and clears the account counter", async () => {
    const user = await createUser({ password: PASSWORD });
    for (let i = 0; i < ACCOUNT_LIMIT - 1; i++) {
      expect(await signInWithPassword({ email: user.email, password: "wrong password" }, ctx, limiter)).toEqual({ status: "invalid" });
    }
    expect(await signInWithPassword({ email: user.email, password: PASSWORD }, ctx, limiter)).toMatchObject({
      status: "ok",
      user: { id: user.id },
    });
    // The counter was reset, so the full allowance is available again.
    for (let i = 0; i < ACCOUNT_LIMIT; i++) {
      expect((await signInWithPassword({ email: user.email, password: "wrong" }, ctx, limiter)).status).toBe("invalid");
    }
  });

  it("blocks an account after too many attempts, even with the right password", async () => {
    const user = await createUser({ password: PASSWORD });
    for (let i = 0; i < ACCOUNT_LIMIT; i++) {
      await signInWithPassword({ email: user.email, password: "wrong" }, ctx, limiter);
    }
    expect(await signInWithPassword({ email: user.email.toUpperCase(), password: PASSWORD }, ctx, limiter)).toMatchObject({
      status: "rate_limited",
    });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).lastLoginAt).toBeNull();
  });

  it("limits unknown addresses the same way (no account enumeration)", async () => {
    const email = fixtureEmail("ghost");
    for (let i = 0; i < ACCOUNT_LIMIT; i++) {
      expect((await signInWithPassword({ email, password: "whatever" }, ctx, limiter)).status).toBe("invalid");
    }
    expect((await signInWithPassword({ email, password: "whatever" }, ctx, limiter)).status).toBe("rate_limited");
  });

  it("limits per IP across different accounts", async () => {
    const ip = "198.51.100." + (Math.floor(Math.random() * 250) + 1);
    const ipLimit = RATE_LIMIT_POLICIES["login:ip"].limit;
    for (let i = 0; i < ipLimit; i++) {
      await signInWithPassword({ email: fixtureEmail("spray"), password: "guess" }, { ...ctx, ip }, limiter);
    }
    const user = await createUser({ password: PASSWORD });
    expect((await signInWithPassword({ email: user.email, password: PASSWORD }, { ...ctx, ip }, limiter)).status).toBe("rate_limited");
    expect((await signInWithPassword({ email: user.email, password: PASSWORD }, { ...ctx, ip: "198.51.100.254" }, limiter)).status).toBe("ok");
  });
});
