import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { verifyPassword } from "@/infrastructure/security/password";
import { hashToken } from "@/infrastructure/security/tokens";
import { resolveActor } from "@/lib/auth/actor";
import { RATE_LIMIT_POLICIES } from "@/lib/rate-limit";
import { signInWithPassword } from "@/modules/identity/application/authenticate";
import {
  changePassword,
  previewPasswordReset,
  requestPasswordReset,
  resetPassword,
} from "@/modules/identity/server";
import { createOrganisation, createUser, fixtureEmail, removeFixtures } from "./support/fixtures";
import { testIdentityDeps } from "./support/identity-deps";

afterAll(removeFixtures);

const OLD = "the original passphrase";
const NEW = "a brand new passphrase";
const newPassword = { password: NEW, confirmPassword: NEW };

async function setup(options: Parameters<typeof createUser>[0] = {}) {
  const env = testIdentityDeps();
  const org = await createOrganisation();
  const user = await createUser({ password: OLD, ...options });
  return { ...env, org, user, ctx: { organisationId: org.id, ip: null } };
}

describe("requesting a password reset", () => {
  it("answers identically for known, unknown, invited and disabled addresses, and only emails active accounts", async () => {
    const { deps, mailer, ctx, user } = await setup();
    const invited = await createUser({ status: "INVITED" });
    const disabled = await createUser({ status: "DISABLED", password: OLD });

    const known = await requestPasswordReset(deps, { email: user.email.toUpperCase() }, ctx);
    const unknown = await requestPasswordReset(deps, { email: fixtureEmail("nobody") }, ctx);
    const inv = await requestPasswordReset(deps, { email: invited.email }, ctx);
    const dis = await requestPasswordReset(deps, { email: disabled.email }, ctx);

    for (const r of [known, unknown, inv, dis]) expect(r.status).toBe("accepted");
    expect([known, unknown, inv, dis].map((r) => r.status === "accepted" && typeof r.deliver)).toEqual([
      "function",
      "undefined",
      "undefined",
      "undefined",
    ]);

    // Nothing is sent until the caller runs the delivery (after the response).
    expect(mailer.sent).toHaveLength(0);
    if (known.status === "accepted") expect(await known.deliver!()).toBe(true);
    expect(mailer.sent.map((m) => [m.to, m.template])).toEqual([[user.email, "password_reset"]]);
    expect(mailer.last(user.email)!.text).toContain("/reset-password/open?token=");
    expect(mailer.last(user.email)!.text).toContain("30 minutes");
  });

  it("stores only a hash, expires after 30 minutes, and supersedes earlier links", async () => {
    const { deps, mailer, ctx, user, setNow } = await setup();
    const first = await requestPasswordReset(deps, { email: user.email }, ctx);
    if (first.status === "accepted") await first.deliver!();
    const firstToken = mailer.tokenFor(user.email);

    const stored = await db.passwordResetToken.findUniqueOrThrow({ where: { tokenHash: hashToken(firstToken) } });
    expect(JSON.stringify(stored)).not.toContain(firstToken);
    expect((stored.expiresAt.getTime() - stored.createdAt.getTime()) / 60_000).toBeCloseTo(30, 0);

    const second = await requestPasswordReset(deps, { email: user.email }, ctx);
    if (second.status === "accepted") await second.deliver!();
    const secondToken = mailer.tokenFor(user.email);
    expect(await previewPasswordReset(deps, firstToken)).toBeNull();
    expect(await previewPasswordReset(deps, secondToken)).toEqual({ email: user.email });

    setNow(new Date(Date.now() + 31 * 60 * 1000));
    expect(await previewPasswordReset(deps, secondToken)).toBeNull();
    expect(await resetPassword(deps, secondToken, newPassword, ctx)).toEqual({ status: "invalid_token" });
  });

  it("rate-limits per address, the same way for unknown addresses", async () => {
    const { deps, ctx } = await setup();
    const email = fixtureEmail("unknown-reset");
    const limit = RATE_LIMIT_POLICIES["password_reset:account"].limit;
    for (let i = 0; i < limit; i++) expect((await requestPasswordReset(deps, { email }, ctx)).status).toBe("accepted");
    expect((await requestPasswordReset(deps, { email }, ctx)).status).toBe("rate_limited");
  });

  it("audits a failed delivery without revealing anything to the requester", async () => {
    const { deps, mailer, ctx, user, org } = await setup();
    mailer.fail = true;
    const result = await requestPasswordReset(deps, { email: user.email }, ctx);
    expect(result.status).toBe("accepted");
    if (result.status === "accepted") expect(await result.deliver!()).toBe(false);
    expect(await db.auditLog.findFirst({ where: { organisationId: org.id, action: "email.delivery_failed" } })).toMatchObject({
      metadata: { template: "password_reset" },
    });
  });
});

describe("resetting the password", () => {
  async function withToken(options: Parameters<typeof createUser>[0] = {}) {
    const env = await setup(options);
    const r = await requestPasswordReset(env.deps, { email: env.user.email }, env.ctx);
    if (r.status === "accepted") await r.deliver!();
    return { ...env, token: env.mailer.tokenFor(env.user.email) };
  }

  it("sets the password, ends every session, audits, and sends a notice", async () => {
    const { deps, mailer, ctx, user, org, token } = await withToken();
    expect(await resolveActor(user.id, user.sessionVersion, org.id)).not.toBeNull();

    const result = await resetPassword(deps, token, newPassword, ctx);
    expect(result.status).toBe("reset");
    if (result.status === "reset") await result.deliver();

    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(await verifyPassword(after.passwordHash!, NEW)).toBe(true);
    expect(after.sessionVersion).toBe(user.sessionVersion + 1);
    expect(await resolveActor(user.id, user.sessionVersion, org.id)).toBeNull();
    expect(await resolveActor(user.id, after.sessionVersion, org.id)).not.toBeNull();

    const actions = (await db.auditLog.findMany({ where: { organisationId: org.id }, orderBy: { at: "asc" } })).map((a) => a.action);
    expect(actions).toEqual(["user.password_reset_requested", "user.password_reset", "user.sessions_revoked"]);
    expect(mailer.last(user.email)?.template).toBe("password_changed_notice");

    expect(await resetPassword(deps, token, newPassword, ctx)).toEqual({ status: "invalid_token" });
  });

  it("verifies an unverified address (the link proved control of the mailbox)", async () => {
    const { deps, ctx, user, org, token } = await withToken({ emailVerified: false });
    await resetPassword(deps, token, newPassword, ctx);
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).emailVerified).toBeInstanceOf(Date);
    expect(await db.auditLog.findFirst({ where: { organisationId: org.id, action: "user.email_verified" } })).toMatchObject({
      metadata: { via: "password_reset" },
    });
  });

  it("validates without consuming the link, and lets one of many concurrent resets win", async () => {
    const { deps, ctx, token } = await withToken();
    expect((await resetPassword(deps, token, { password: "short", confirmPassword: "short" }, ctx)).status).toBe("invalid");
    expect(await previewPasswordReset(deps, token)).not.toBeNull();

    const results = await Promise.all(Array.from({ length: 4 }, () => resetPassword(deps, token, newPassword, ctx)));
    expect(results.filter((r) => r.status === "reset")).toHaveLength(1);
  });

  it("refuses a common password without consuming the link", async () => {
    const { deps, ctx, token } = await withToken();
    expect(await resetPassword(deps, token, { password: "1Q2w3e4r5t", confirmPassword: "1Q2w3e4r5t" }, ctx)).toEqual({
      status: "invalid",
      fieldErrors: { password: ["This password is too common and easy to guess. Choose a different one."] },
    });
    expect((await resetPassword(deps, token, newPassword, ctx)).status).toBe("reset");
  });

  it("refuses a link for an account disabled after the request", async () => {
    const { deps, ctx, user, token } = await withToken();
    await db.user.update({ where: { id: user.id }, data: { status: "DISABLED" } });
    expect(await resetPassword(deps, token, newPassword, ctx)).toEqual({ status: "invalid_token" });
    expect(await verifyPassword((await db.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash!, OLD)).toBe(true);
  });

  it("lifts a sign-in lockout for the account", async () => {
    const { deps, ctx, user, token } = await withToken();
    for (let i = 0; i < RATE_LIMIT_POLICIES["login:account"].limit; i++) {
      await signInWithPassword({ email: user.email, password: "wrong" }, { ...ctx, ip: null }, deps.limiter);
    }
    expect((await signInWithPassword({ email: user.email, password: OLD }, { ...ctx, ip: null }, deps.limiter)).status).toBe("rate_limited");

    await resetPassword(deps, token, newPassword, ctx);
    expect((await signInWithPassword({ email: user.email, password: NEW }, { ...ctx, ip: null }, deps.limiter)).status).toBe("ok");
  });
});

describe("changing the password while signed in", () => {
  const change = (current: string, next = NEW, confirm = next) => ({ currentPassword: current, password: next, confirmPassword: confirm });

  it("requires the current password and a different new one", async () => {
    const { deps, user, org } = await setup();
    const actor = { userId: user.id, organisationId: org.id };
    expect(await changePassword(deps, actor, change("wrong password"), { ip: null })).toEqual({
      status: "invalid",
      fieldErrors: { currentPassword: ["Your current password is incorrect"] },
    });
    expect(await changePassword(deps, actor, change(OLD, OLD), { ip: null })).toEqual({
      status: "invalid",
      fieldErrors: { password: ["Choose a password different from your current one"] },
    });
    const mismatch = await changePassword(deps, actor, change(OLD, NEW, "mismatch"), { ip: null });
    expect(mismatch.status === "invalid" && mismatch.fieldErrors.confirmPassword).toBeTruthy();
    expect(await verifyPassword((await db.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash!, OLD)).toBe(true);
  });

  it("refuses a common new password and keeps the old one", async () => {
    const { deps, user, org } = await setup();
    expect(await changePassword(deps, { userId: user.id, organisationId: org.id }, change(OLD, "QWERTYUIOP"), { ip: null })).toEqual({
      status: "invalid",
      fieldErrors: { password: ["This password is too common and easy to guess. Choose a different one."] },
    });
    expect(await verifyPassword((await db.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash!, OLD)).toBe(true);
  });

  it("changes the password, signs out every session (this one too), audits, and invalidates reset links", async () => {
    const { deps, mailer, ctx, user, org } = await setup();
    const pending = await requestPasswordReset(deps, { email: user.email }, ctx);
    if (pending.status === "accepted") await pending.deliver!();
    const resetToken = mailer.tokenFor(user.email);

    const result = await changePassword(deps, { userId: user.id, organisationId: org.id }, change(OLD), { ip: null });
    expect(result.status).toBe("changed");
    if (result.status === "changed") await result.deliver();

    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(await verifyPassword(after.passwordHash!, NEW)).toBe(true);
    expect(await resolveActor(user.id, user.sessionVersion, org.id)).toBeNull();
    expect(await previewPasswordReset(deps, resetToken)).toBeNull();
    expect(mailer.last(user.email)?.template).toBe("password_changed_notice");
    const actions = (await db.auditLog.findMany({ where: { organisationId: org.id, actorId: user.id }, orderBy: { at: "asc" } })).map((a) => a.action);
    expect(actions).toEqual(["user.password_changed", "user.sessions_revoked"]);
  });

  it("rate-limits attempts per account (wrong current passwords count)", async () => {
    const { deps, user, org } = await setup();
    const actor = { userId: user.id, organisationId: org.id };
    for (let i = 0; i < RATE_LIMIT_POLICIES["password_change:account"].limit; i++) {
      await changePassword(deps, actor, change("wrong guess"), { ip: null });
    }
    expect((await changePassword(deps, actor, change(OLD), { ip: null })).status).toBe("rate_limited");
  });
});
