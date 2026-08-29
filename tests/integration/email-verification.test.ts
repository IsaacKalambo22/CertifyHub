import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { resolveActor } from "@/lib/auth/actor";
import { RATE_LIMIT_POLICIES } from "@/lib/rate-limit";
import { confirmEmailVerification, registerUser, resendEmailVerification } from "@/modules/identity/server";
import { createOrganisation, fixtureEmail, removeFixtures } from "./support/fixtures";
import { testIdentityDeps } from "./support/identity-deps";

afterAll(removeFixtures);

const PASSWORD = "a perfectly fine passphrase";

async function registered() {
  const env = testIdentityDeps();
  const org = await createOrganisation();
  const email = fixtureEmail("verify");
  await registerUser(env.deps, { firstName: "Vera", lastName: "Fied", email, password: PASSWORD, confirmPassword: PASSWORD }, { organisationId: org.id, ip: null });
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  return { ...env, org, email, user, ctx: { organisationId: org.id, ip: null } };
}

describe("email verification", () => {
  it("verifies once with the emailed token, records it, and the actor becomes verified", async () => {
    const { deps, mailer, org, email, user, ctx } = await registered();
    expect((await resolveActor(user.id, user.sessionVersion, org.id))?.emailVerified).toBe(false);

    const token = mailer.tokenFor(email);
    expect(await confirmEmailVerification(deps, token, ctx)).toEqual({ status: "verified" });
    expect(await confirmEmailVerification(deps, token, ctx)).toEqual({ status: "invalid" });

    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).emailVerified).toBeInstanceOf(Date);
    expect((await resolveActor(user.id, user.sessionVersion, org.id))?.emailVerified).toBe(true);
    const audit = await db.auditLog.findMany({ where: { organisationId: org.id, action: "user.email_verified" } });
    expect(audit.map((a) => a.metadata)).toEqual([{ via: "verification_link" }]);
  });

  it("rejects malformed, unknown and expired tokens", async () => {
    const { deps, mailer, email, ctx, setNow } = await registered();
    expect(await confirmEmailVerification(deps, "not-a-token", ctx)).toEqual({ status: "invalid" });
    expect(await confirmEmailVerification(deps, "A".repeat(43), ctx)).toEqual({ status: "invalid" });
    expect(await confirmEmailVerification(deps, undefined, ctx)).toEqual({ status: "invalid" });

    setNow(new Date(Date.now() + 25 * 60 * 60 * 1000));
    expect(await confirmEmailVerification(deps, mailer.tokenFor(email), ctx)).toEqual({ status: "invalid" });
  });

  it("lets exactly one of several concurrent confirmations succeed", async () => {
    const { deps, mailer, org, email, ctx } = await registered();
    const token = mailer.tokenFor(email);
    const results = await Promise.all(Array.from({ length: 6 }, () => confirmEmailVerification(deps, token, ctx)));
    expect(results.filter((r) => r.status === "verified")).toHaveLength(1);
    expect(await db.auditLog.count({ where: { organisationId: org.id, action: "user.email_verified" } })).toBe(1);
  });

  it("does not verify an address the user no longer has", async () => {
    const { deps, mailer, email, user, ctx } = await registered();
    const token = mailer.tokenFor(email);
    await db.user.update({ where: { id: user.id }, data: { email: fixtureEmail("changed") } });
    expect(await confirmEmailVerification(deps, token, ctx)).toEqual({ status: "invalid" });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).emailVerified).toBeNull();
  });

  it("resending issues a new link and invalidates the old one", async () => {
    const { deps, mailer, email, user, ctx } = await registered();
    const first = mailer.tokenFor(email);

    expect(await resendEmailVerification(deps, user.id, ctx)).toEqual({ status: "sent" });
    const second = mailer.tokenFor(email);
    expect(second).not.toBe(first);

    expect(await confirmEmailVerification(deps, first, ctx)).toEqual({ status: "invalid" });
    expect(await confirmEmailVerification(deps, second, ctx)).toEqual({ status: "verified" });
    expect(await resendEmailVerification(deps, user.id, ctx)).toEqual({ status: "already_verified" });
  });

  it("rate-limits resends per account and reports email failures truthfully", async () => {
    const { deps, mailer, org, user, ctx } = await registered();
    const limit = RATE_LIMIT_POLICIES["verification_resend:account"].limit;

    mailer.fail = true;
    expect(await resendEmailVerification(deps, user.id, ctx)).toEqual({ status: "send_failed" });
    expect(await db.auditLog.count({ where: { organisationId: org.id, action: "email.delivery_failed" } })).toBe(1);
    mailer.fail = false;

    for (let i = 1; i < limit; i++) expect((await resendEmailVerification(deps, user.id, ctx)).status).toBe("sent");
    expect((await resendEmailVerification(deps, user.id, ctx)).status).toBe("rate_limited");
  });
});
