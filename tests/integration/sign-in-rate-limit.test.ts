import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { PostgresRateLimiter } from "@/infrastructure/rate-limit";
import { RATE_LIMIT_POLICIES } from "@/lib/rate-limit";
import { signInWithPassword } from "@/modules/identity/application/authenticate";
import { createUser, fixtureEmail, removeFixtures } from "./support/fixtures";

afterAll(removeFixtures);

const PASSWORD = "correct horse battery staple";
const limiter = new PostgresRateLimiter(db, { cleanupProbability: 0 });
const ACCOUNT_LIMIT = RATE_LIMIT_POLICIES["login:account"].limit;

describe("signInWithPassword", () => {
  it("signs in and clears the account counter", async () => {
    const user = await createUser({ password: PASSWORD });
    for (let i = 0; i < ACCOUNT_LIMIT - 1; i++) {
      expect(await signInWithPassword({ email: user.email, password: "wrong password" }, { ip: null }, limiter)).toEqual({ status: "invalid" });
    }
    expect(await signInWithPassword({ email: user.email, password: PASSWORD }, { ip: null }, limiter)).toMatchObject({
      status: "ok",
      user: { id: user.id },
    });
    // The counter was reset, so the full allowance is available again.
    for (let i = 0; i < ACCOUNT_LIMIT; i++) {
      expect((await signInWithPassword({ email: user.email, password: "wrong" }, { ip: null }, limiter)).status).toBe("invalid");
    }
  });

  it("blocks an account after too many attempts, even with the right password", async () => {
    const user = await createUser({ password: PASSWORD });
    for (let i = 0; i < ACCOUNT_LIMIT; i++) {
      await signInWithPassword({ email: user.email, password: "wrong" }, { ip: null }, limiter);
    }
    expect(await signInWithPassword({ email: user.email.toUpperCase(), password: PASSWORD }, { ip: null }, limiter)).toMatchObject({
      status: "rate_limited",
    });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).lastLoginAt).toBeNull();
  });

  it("limits unknown addresses the same way (no account enumeration)", async () => {
    const email = fixtureEmail("ghost");
    for (let i = 0; i < ACCOUNT_LIMIT; i++) {
      expect((await signInWithPassword({ email, password: "whatever" }, { ip: null }, limiter)).status).toBe("invalid");
    }
    expect((await signInWithPassword({ email, password: "whatever" }, { ip: null }, limiter)).status).toBe("rate_limited");
  });

  it("limits per IP across different accounts", async () => {
    const ip = "198.51.100." + (Math.floor(Math.random() * 250) + 1);
    const ipLimit = RATE_LIMIT_POLICIES["login:ip"].limit;
    for (let i = 0; i < ipLimit; i++) {
      await signInWithPassword({ email: fixtureEmail("spray"), password: "guess" }, { ip }, limiter);
    }
    const user = await createUser({ password: PASSWORD });
    expect((await signInWithPassword({ email: user.email, password: PASSWORD }, { ip }, limiter)).status).toBe("rate_limited");
    expect((await signInWithPassword({ email: user.email, password: PASSWORD }, { ip: "198.51.100.254" }, limiter)).status).toBe("ok");
  });
});
