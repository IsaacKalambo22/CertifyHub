import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { resolveActor } from "@/lib/auth/actor";
import { RATE_LIMIT_POLICIES } from "@/lib/rate-limit";
import {
  confirmEmailCode,
  previewPendingVerification,
  registerUser,
  requestPasswordReset,
  resendVerificationCode,
  resetPassword,
} from "@/modules/identity/server";
import { createOrganisation, createUser, fixtureEmail, removeFixtures } from "./support/fixtures";
import { testIdentityDeps } from "./support/identity-deps";

afterAll(removeFixtures);

const PASSWORD = "a perfectly fine passphrase";
const form = (email: string, password = PASSWORD) => ({ firstName: "Vera", lastName: "Fied", email, password, confirmPassword: password });

async function registered(email = fixtureEmail("verify")) {
  const env = testIdentityDeps();
  const org = await createOrganisation();
  const ctx = { organisationId: org.id, ip: null };
  const result = await registerUser(env.deps, form(email), ctx);
  if (result.status !== "accepted") throw new Error(result.status);
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  return { ...env, org, email, user, ctx, browser: { pendingToken: result.pendingToken }, session: { userId: user.id } };
}

const otherCode = (code: string) => (code === "000000" ? "000001" : "000000");
const isVerified = async (id: string) => !!(await db.user.findUniqueOrThrow({ where: { id } })).emailVerified;

describe("confirming the emailed code", () => {
  it("verifies once from the registering browser, and records it", async () => {
    const { deps, mailer, org, email, user, ctx, browser } = await registered();
    expect(await previewPendingVerification(deps, browser.pendingToken)).toEqual({ email });
    const code = mailer.codeFor(email);

    expect(await confirmEmailCode(deps, browser, code, ctx)).toEqual({ status: "verified" });
    expect(await confirmEmailCode(deps, browser, code, ctx)).toEqual({ status: "incorrect" });

    expect((await resolveActor(user.id, user.sessionVersion, org.id))?.emailVerified).toBe(true);
    const audit = await db.auditLog.findMany({ where: { organisationId: org.id, action: "user.email_verified" } });
    expect(audit.map((a) => a.metadata)).toEqual([{ via: "verification_code" }]);
  });

  it("works from a signed-in session, with the code pasted with spaces or a hyphen", async () => {
    for (const separator of [" ", "-"]) {
      const { deps, mailer, email, user, ctx, session } = await registered();
      const code = mailer.codeFor(email);
      expect(await confirmEmailCode(deps, session, ` ${code.slice(0, 3)}${separator}${code.slice(3)}\n`, ctx)).toEqual({ status: "verified" });
      expect(await isVerified(user.id)).toBe(true);
    }
  });

  it("rejects malformed codes without using up an attempt", async () => {
    const { deps, ctx, session, user } = await registered();
    for (const bad of ["", "12345", "1234567", "abcdef", undefined, "１２３４５６"]) {
      expect((await confirmEmailCode(deps, session, bad, ctx)).status).toBe("invalid");
    }
    expect((await db.emailVerificationToken.findFirstOrThrow({ where: { userId: user.id } })).attempts).toBe(0);
  });

  it("stops accepting a code after five wrong tries, even the right one", async () => {
    const { deps, mailer, email, user, ctx, browser } = await registered();
    const code = mailer.codeFor(email);
    for (let i = 0; i < 5; i++) expect(await confirmEmailCode(deps, browser, otherCode(code), ctx)).toEqual({ status: "incorrect" });
    expect(await confirmEmailCode(deps, browser, code, ctx)).toEqual({ status: "incorrect" });
    expect(await isVerified(user.id)).toBe(false);

    await resendVerificationCode(deps, browser, ctx);
    expect(await confirmEmailCode(deps, browser, mailer.codeFor(email), ctx)).toEqual({ status: "verified" });
  });

  it("caps guesses per account across codes", async () => {
    const { deps, ctx, session, mailer, email } = await registered();
    const { limit } = RATE_LIMIT_POLICIES["verification_code:account"];
    const wrong = otherCode(mailer.codeFor(email));
    for (let i = 0; i < limit; i++) await confirmEmailCode(deps, session, wrong, ctx);
    expect((await confirmEmailCode(deps, session, mailer.codeFor(email), ctx)).status).toBe("rate_limited");
  });

  it("rejects an expired code, and a browser whose registration is too old", async () => {
    const { deps, mailer, email, ctx, setNow, browser, session } = await registered();
    const code = mailer.codeFor(email);
    setNow(new Date(Date.now() + 16 * 60 * 1000));
    expect(await confirmEmailCode(deps, browser, code, ctx)).toEqual({ status: "incorrect" });
    setNow(new Date(Date.now() + 121 * 60 * 1000));
    expect(await confirmEmailCode(deps, browser, code, ctx)).toEqual({ status: "no_pending" });
    expect(await previewPendingVerification(deps, browser.pendingToken)).toBeNull();
    expect(await confirmEmailCode(deps, session, code, ctx)).toEqual({ status: "incorrect" });
  });

  it("refuses unknown browsers and another user's code", async () => {
    const a = await registered();
    const b = await registered();
    expect(await confirmEmailCode(a.deps, { pendingToken: "A".repeat(43) }, a.mailer.codeFor(a.email), a.ctx)).toEqual({ status: "no_pending" });
    const code = a.mailer.codeFor(a.email);
    if (code !== b.mailer.codeFor(b.email)) {
      expect(await confirmEmailCode(b.deps, b.browser, code, b.ctx)).toEqual({ status: "incorrect" });
    }
    expect(await isVerified(b.user.id)).toBe(false);
  });

  it("lets exactly one of several concurrent confirmations succeed", async () => {
    const { deps, mailer, org, email, ctx, browser } = await registered();
    const code = mailer.codeFor(email);
    const results = await Promise.all(Array.from({ length: 6 }, () => confirmEmailCode(deps, browser, code, ctx)));
    expect(results.filter((r) => r.status === "verified")).toHaveLength(1);
    expect(await db.auditLog.count({ where: { organisationId: org.id, action: "user.email_verified" } })).toBe(1);
  });

  it("does not verify an address the user no longer has", async () => {
    const { deps, mailer, email, user, ctx, session } = await registered();
    const code = mailer.codeFor(email);
    await db.user.update({ where: { id: user.id }, data: { email: fixtureEmail("changed") } });
    expect(await confirmEmailCode(deps, session, code, ctx)).toEqual({ status: "incorrect" });
    expect(await isVerified(user.id)).toBe(false);
  });
});

describe("sending a new code", () => {
  it("replaces the old code; the registering browser can still use the new one", async () => {
    const { deps, mailer, email, ctx, browser, session } = await registered();
    const first = mailer.codeFor(email);
    expect(await resendVerificationCode(deps, session, ctx)).toEqual({ status: "sent", email });
    const second = mailer.codeFor(email);
    if (first !== second) expect(await confirmEmailCode(deps, browser, first, ctx)).toEqual({ status: "incorrect" });
    expect(await confirmEmailCode(deps, browser, second, ctx)).toEqual({ status: "verified" });
    expect(await resendVerificationCode(deps, session, ctx)).toEqual({ status: "already_verified" });
  });

  it("is limited per account and reports email failures truthfully", async () => {
    const { deps, mailer, org, ctx, session } = await registered();
    const { limit } = RATE_LIMIT_POLICIES["verification_resend:account"];
    mailer.fail = true;
    expect(await resendVerificationCode(deps, session, ctx)).toEqual({ status: "send_failed" });
    expect(await db.auditLog.count({ where: { organisationId: org.id, action: "email.delivery_failed" } })).toBe(1);
    mailer.fail = false;
    for (let i = 1; i < limit; i++) expect((await resendVerificationCode(deps, session, ctx)).status).toBe("sent");
    expect((await resendVerificationCode(deps, session, ctx)).status).toBe("rate_limited");
  });
});

describe("registering an address that already has an account", () => {
  it("answers like a new one at every step, never sends a code, and leaves the owner alone", async () => {
    const { deps, mailer } = testIdentityDeps();
    const org = await createOrganisation();
    const ctx = { organisationId: org.id, ip: null };
    const owner = await createUser();

    const result = await registerUser(deps, form(owner.email), ctx);
    expect(result).toEqual({ status: "accepted", emailSent: true, pendingToken: expect.stringMatching(/^[\w-]{43}$/) });
    const browser = { pendingToken: (result as { pendingToken: string }).pendingToken };
    expect(await previewPendingVerification(deps, browser.pendingToken)).toEqual({ email: owner.email });
    expect(await confirmEmailCode(deps, browser, "123456", ctx)).toEqual({ status: "incorrect" });

    const { limit } = RATE_LIMIT_POLICIES["verification_resend:account"];
    for (let i = 0; i < limit; i++) expect(await resendVerificationCode(deps, browser, ctx)).toEqual({ status: "sent", email: owner.email });
    expect((await resendVerificationCode(deps, browser, ctx)).status).toBe("rate_limited");
    expect(new Set(mailer.sent.map((m) => m.template))).toEqual(new Set(["existing_account_notice"]));
  });

  it("doesn't cancel or use up the code of an owner who is still verifying", async () => {
    const owner = await registered();
    const code = owner.mailer.codeFor(owner.email);
    const stranger = await registerUser(owner.deps, form(owner.email, "some other passphrase"), owner.ctx);
    const browser = { pendingToken: (stranger as { pendingToken: string }).pendingToken };
    for (let i = 0; i < 6; i++) await confirmEmailCode(owner.deps, browser, otherCode(code), owner.ctx);
    // Even the right code is useless in the stranger's browser.
    expect(await confirmEmailCode(owner.deps, browser, code, owner.ctx)).toEqual({ status: "incorrect" });
    expect(await confirmEmailCode(owner.deps, owner.browser, code, owner.ctx)).toEqual({ status: "verified" });
  });

  it("lets the real owner take over an account a stranger pre-registered", async () => {
    const stranger = await registered();
    const { deps, mailer, email, user, ctx } = stranger;
    const victim = await registerUser(deps, form(email, "the owner's passphrase"), ctx);
    expect(victim.status).toBe("accepted");
    expect(mailer.last(email)).toMatchObject({ template: "existing_account_notice", text: expect.stringContaining("Forgot password?") });

    const request = await requestPasswordReset(deps, { email }, ctx);
    if (request.status === "accepted") await request.deliver?.();
    const set = { password: "the owner's passphrase", confirmPassword: "the owner's passphrase" };
    expect((await resetPassword(deps, mailer.tokenFor(email), set, ctx)).status).toBe("reset");

    // The stranger's session and browser are both dead.
    expect(await resolveActor(user.id, user.sessionVersion, ctx.organisationId)).toBeNull();
    expect(await confirmEmailCode(deps, stranger.browser, "123456", ctx)).toEqual({ status: "incorrect" });
  });
});
