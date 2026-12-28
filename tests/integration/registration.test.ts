import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { verifyPassword } from "@/infrastructure/security/password";
import { hashToken } from "@/infrastructure/security/tokens";
import { RATE_LIMIT_POLICIES } from "@/lib/rate-limit";
import { registerUser } from "@/modules/identity/server";
import { createOrganisation, createUser, fixtureEmail, removeFixtures } from "./support/fixtures";
import { testIdentityDeps, testIp } from "./support/identity-deps";

afterAll(removeFixtures);

const PASSWORD = "a perfectly fine passphrase";
const form = (email: string, extra: Record<string, unknown> = {}) => ({
  firstName: " Ada ",
  lastName: "Lovelace",
  email,
  password: PASSWORD,
  confirmPassword: PASSWORD,
  ...extra,
});

describe("registerUser", () => {
  it("creates an ACTIVE, unverified PARTICIPANT in the request's organisation and emails a code", async () => {
    const { deps, mailer } = testIdentityDeps();
    const org = await createOrganisation();
    const email = fixtureEmail("reg");

    const result = await registerUser(deps, form(email.toUpperCase()), { organisationId: org.id, ip: testIp() });
    expect(result).toMatchObject({ status: "accepted", emailSent: true });

    const user = await db.user.findUniqueOrThrow({
      where: { email },
      include: { roles: { include: { role: true } }, emailVerificationTokens: true },
    });
    expect(user).toMatchObject({ status: "ACTIVE", emailVerified: null, firstName: "Ada", lastName: "Lovelace", name: "Ada Lovelace" });
    expect(await verifyPassword(user.passwordHash!, PASSWORD)).toBe(true);
    expect(user.roles.map((r) => [r.role.key, r.organisationId])).toEqual([["PARTICIPANT", org.id]]);

    const message = mailer.last(email)!;
    expect(message.template).toBe("email_verification");
    const code = mailer.codeFor(email);
    const [stored] = user.emailVerificationTokens;
    expect(user.emailVerificationTokens).toHaveLength(1);
    const { pendingToken } = result as { pendingToken: string };
    expect(stored.tokenHash).toBe(hashToken(pendingToken));
    expect(stored.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(pendingToken);
    // Neither the code nor an unkeyed hash of it is stored, and the email doesn't carry the browser's token.
    expect([stored.codeHash, stored.tokenHash]).not.toContain(code);
    expect(stored.codeHash).not.toBe(hashToken(code));
    expect(message.text + message.html).not.toContain(pendingToken);

    const audit = await db.auditLog.findMany({ where: { organisationId: org.id }, orderBy: { at: "asc" } });
    expect(audit.map((a) => [a.action, a.actorId, a.metadata])).toEqual([
      ["user.registered", user.id, {}],
      ["user.role_assigned", user.id, { roleKey: "PARTICIPANT" }],
    ]);
  });

  it("refuses a common password, whatever its case, and creates nothing", async () => {
    const { deps, mailer } = testIdentityDeps();
    const org = await createOrganisation();
    const email = fixtureEmail("common");
    for (const password of ["qwertyuiop", "QWERTYuiop"]) {
      expect(await registerUser(deps, form(email, { password, confirmPassword: password }), { organisationId: org.id, ip: null })).toEqual({
        status: "invalid",
        fieldErrors: { password: ["This password is too common and easy to guess. Choose a different one."] },
      });
    }
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
    expect(mailer.sent).toHaveLength(0);
  });

  it("never takes the role or organisation from the submitted data", async () => {
    const { deps } = testIdentityDeps();
    const org = await createOrganisation();
    const other = await createOrganisation();
    const email = fixtureEmail("forged");

    await registerUser(deps, form(email, { roleKeys: ["SUPER_ADMIN"], role: "SUPER_ADMIN", organisationId: other.id }), {
      organisationId: org.id,
      ip: null,
    });

    const roles = await db.userRole.findMany({ where: { user: { email } }, include: { role: true } });
    expect(roles.map((r) => [r.role.key, r.organisationId])).toEqual([["PARTICIPANT", org.id]]);
  });

  it("answers an already-registered address exactly like a new one, changes nothing, and notifies the owner", async () => {
    const { deps, mailer } = testIdentityDeps();
    const org = await createOrganisation();
    const existing = await createUser({ password: "the original password" });

    const result = await registerUser(deps, form(existing.email), { organisationId: org.id, ip: null });

    expect(result).toMatchObject({ status: "accepted", emailSent: true });
    const after = await db.user.findUniqueOrThrow({ where: { id: existing.id }, include: { roles: true } });
    expect(after.passwordHash).toBe(existing.passwordHash);
    expect(after.roles).toEqual([]);
    expect(mailer.last(existing.email)?.template).toBe("existing_account_notice");
    expect(mailer.last(existing.email)?.text).not.toMatch(/token=/);
    expect(await db.auditLog.count({ where: { organisationId: org.id } })).toBe(0);
  });

  it("creates exactly one account when the same address registers concurrently", async () => {
    const { deps } = testIdentityDeps();
    const org = await createOrganisation();
    const email = fixtureEmail("race");

    const results = await Promise.all([1, 2, 3].map(() => registerUser(deps, form(email), { organisationId: org.id, ip: null })));

    expect(results.every((r) => r.status === "accepted")).toBe(true);
    expect(await db.user.count({ where: { email } })).toBe(1);
  });

  it("rejects invalid input without creating anything", async () => {
    const { deps, mailer } = testIdentityDeps();
    const org = await createOrganisation();
    const email = fixtureEmail("invalid");

    const result = await registerUser(
      deps,
      { firstName: "", lastName: "X", email, password: "short", confirmPassword: "different" },
      { organisationId: org.id, ip: null },
    );

    expect(result.status).toBe("invalid");
    if (result.status === "invalid") {
      expect(Object.keys(result.fieldErrors).sort()).toEqual(["confirmPassword", "firstName", "password"]);
    }
    const mismatch = await registerUser(deps, form(email, { confirmPassword: "something else entirely" }), { organisationId: org.id, ip: null });
    expect(mismatch.status === "invalid" && mismatch.fieldErrors.confirmPassword).toBeTruthy();
    expect(await db.user.count({ where: { email } })).toBe(0);
    expect(mailer.sent).toHaveLength(0);
  });

  it("reports an email failure truthfully, keeps the account and audits the failure", async () => {
    const { deps, mailer } = testIdentityDeps();
    mailer.fail = true;
    const org = await createOrganisation();
    const email = fixtureEmail("smtpfail");

    const result = await registerUser(deps, form(email), { organisationId: org.id, ip: null });

    expect(result).toMatchObject({ status: "accepted", emailSent: false });
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    const failure = await db.auditLog.findFirstOrThrow({ where: { organisationId: org.id, action: "email.delivery_failed" } });
    expect(failure).toMatchObject({ entityId: user.id, metadata: { template: "email_verification" } });
  });

  it("limits attempts per address and per IP, the same way for new and existing addresses", async () => {
    const { deps } = testIdentityDeps();
    const org = await createOrganisation();
    const perAccount = RATE_LIMIT_POLICIES["registration:account"].limit;
    const email = fixtureEmail("limited");

    for (let i = 0; i < perAccount; i++) {
      expect((await registerUser(deps, form(email), { organisationId: org.id, ip: null })).status).toBe("accepted");
    }
    expect((await registerUser(deps, form(email), { organisationId: org.id, ip: null })).status).toBe("rate_limited");

    const ip = "2001:db8::" + Math.floor(Math.random() * 0xffff).toString(16);
    const perIp = RATE_LIMIT_POLICIES["registration:ip"].limit;
    for (let i = 0; i < perIp; i++) {
      await registerUser(deps, form(fixtureEmail("ip")), { organisationId: org.id, ip });
    }
    const blocked = await registerUser(deps, form(fixtureEmail("ip")), { organisationId: org.id, ip });
    expect(blocked).toMatchObject({ status: "rate_limited", retryAfterSeconds: expect.any(Number) });
  });
});
