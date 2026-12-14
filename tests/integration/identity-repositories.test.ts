import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { hashToken, issueToken } from "@/infrastructure/security/tokens";
import { guardLastSuperAdmin, identityStore, LastSuperAdminError } from "@/modules/identity/server";
import { assignRole, createOrganisation, createUser, fixtureEmail, removeFixtures } from "./support/fixtures";

afterAll(removeFixtures);

const repos = identityStore.repositories;
const inOneHour = () => new Date(Date.now() + 60 * 60 * 1000);
const anHourAgo = () => new Date(Date.now() - 60 * 60 * 1000);

/** Runs `n` consumers concurrently, each in its own transaction (its own connection). */
async function race<T>(n: number, work: () => Promise<T>) {
  return Promise.all(Array.from({ length: n }, work));
}

describe("users", () => {
  it("creates users with a lower-cased email and a derived display name", async () => {
    const email = fixtureEmail("Repo").toUpperCase().replace("@IT.", "@it.");
    const user = await repos.users.create({ email: `  ${email} `, firstName: "Ada", lastName: "Lovelace", status: "INVITED" });
    expect(user.email).toBe(email.toLowerCase());
    expect(user.name).toBe("Ada Lovelace");
    expect(user.emailVerified).toBeNull();
    expect(await repos.users.findByEmail(email)).toMatchObject({ id: user.id });
  });

  it("ends every session when the password or status changes", async () => {
    const user = await createUser();
    await repos.users.setPassword(user.id, "argon2-hash-placeholder");
    await repos.users.setStatus(user.id, "DISABLED");
    const after = await repos.users.findById(user.id);
    expect(after?.sessionVersion).toBe(user.sessionVersion + 2);
    expect(after?.status).toBe("DISABLED");
  });

  it("keeps the display name in step with first and last name", async () => {
    const user = await createUser();
    await repos.users.updateName(user.id, { firstName: "Grace", lastName: "Hopper" });
    expect(await repos.users.findById(user.id)).toMatchObject({ firstName: "Grace", lastName: "Hopper", name: "Grace Hopper" });
  });
});

describe("email verification tokens", () => {
  it("stores only the hash and consumes a token exactly once", async () => {
    const user = await createUser({ emailVerified: false });
    const { token, tokenHash } = issueToken();
    await repos.emailVerificationTokens.issue({ userId: user.id, email: user.email, tokenHash, expiresAt: inOneHour() });

    const stored = await db.emailVerificationToken.findUniqueOrThrow({ where: { tokenHash } });
    expect(JSON.stringify(stored)).not.toContain(token);

    expect(await repos.emailVerificationTokens.consume(hashToken(token), new Date())).toEqual({
      userId: user.id,
      email: user.email,
    });
    expect(await repos.emailVerificationTokens.consume(tokenHash, new Date())).toBeNull();
  });

  it("rejects expired and unknown tokens", async () => {
    const user = await createUser({ emailVerified: false });
    const { tokenHash } = issueToken();
    await repos.emailVerificationTokens.issue({ userId: user.id, email: user.email, tokenHash, expiresAt: anHourAgo() });
    expect(await repos.emailVerificationTokens.consume(tokenHash, new Date())).toBeNull();
    expect(await repos.emailVerificationTokens.consume(issueToken().tokenHash, new Date())).toBeNull();
  });

  it("supersedes earlier tokens when a new one is issued (resend)", async () => {
    const user = await createUser({ emailVerified: false });
    const first = issueToken();
    const second = issueToken();
    await repos.emailVerificationTokens.issue({ userId: user.id, email: user.email, tokenHash: first.tokenHash, expiresAt: inOneHour() });
    await repos.emailVerificationTokens.issue({ userId: user.id, email: user.email, tokenHash: second.tokenHash, expiresAt: inOneHour() });
    expect(await repos.emailVerificationTokens.consume(first.tokenHash, new Date())).toBeNull();
    expect(await repos.emailVerificationTokens.consume(second.tokenHash, new Date())).not.toBeNull();
  });

  it("lets exactly one of many concurrent consumers win", async () => {
    const user = await createUser({ emailVerified: false });
    const { tokenHash } = issueToken();
    await repos.emailVerificationTokens.issue({ userId: user.id, email: user.email, tokenHash, expiresAt: inOneHour() });
    const results = await race(8, () =>
      identityStore.transaction((r) => r.emailVerificationTokens.consume(tokenHash, new Date())),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});

describe("password reset tokens", () => {
  it("consumes once, supersedes on reissue, and is race-safe", async () => {
    const user = await createUser();
    const old = issueToken();
    const current = issueToken();
    await repos.passwordResetTokens.issue({ userId: user.id, tokenHash: old.tokenHash, expiresAt: inOneHour() });
    await repos.passwordResetTokens.issue({ userId: user.id, tokenHash: current.tokenHash, expiresAt: inOneHour() });
    expect(await repos.passwordResetTokens.consume(old.tokenHash, new Date())).toBeNull();

    const results = await race(8, () => identityStore.transaction((r) => r.passwordResetTokens.consume(current.tokenHash, new Date())));
    expect(results.filter(Boolean)).toEqual([{ userId: user.id }]);
  });

  it("can invalidate every active token (e.g. after a password change)", async () => {
    const user = await createUser();
    const { tokenHash } = issueToken();
    await repos.passwordResetTokens.issue({ userId: user.id, tokenHash, expiresAt: inOneHour() });
    expect(await repos.passwordResetTokens.invalidateActive(user.id, new Date())).toBe(1);
    expect(await repos.passwordResetTokens.consume(tokenHash, new Date())).toBeNull();
  });
});

describe("invitations", () => {
  async function invite(organisationId: string, userId: string, email: string, expiresAt = inOneHour()) {
    const issued = issueToken();
    const invitation = await repos.invitations.create({ organisationId, userId, email, tokenHash: issued.tokenHash, invitedById: null, expiresAt });
    return { invitation, ...issued };
  }

  it("never returns the token hash", async () => {
    const org = await createOrganisation();
    const user = await createUser({ status: "INVITED", emailVerified: false });
    const { invitation, tokenHash } = await invite(org.id, user.id, user.email);
    expect(JSON.stringify(invitation)).not.toContain(tokenHash);
    expect(invitation).not.toHaveProperty("tokenHash");
  });

  it("revokes the previous pending invitation when a new one is created", async () => {
    const org = await createOrganisation();
    const user = await createUser({ status: "INVITED", emailVerified: false });
    const first = await invite(org.id, user.id, user.email);
    const second = await invite(org.id, user.id, user.email);
    expect(await repos.invitations.findById(org.id, first.invitation.id)).toMatchObject({ status: "REVOKED" });
    expect(await repos.invitations.findLatestPending(org.id, user.id)).toMatchObject({ id: second.invitation.id });
    expect(await repos.invitations.consume(first.tokenHash, new Date())).toBeNull();
  });

  it("accepts exactly once, even under concurrency, and not after expiry", async () => {
    const org = await createOrganisation();
    const user = await createUser({ status: "INVITED", emailVerified: false });
    const { tokenHash } = await invite(org.id, user.id, user.email);
    const results = await race(8, () => identityStore.transaction((r) => r.invitations.consume(tokenHash, new Date())));
    const winners = results.filter(Boolean);
    expect(winners).toHaveLength(1);
    expect(winners[0]).toMatchObject({ status: "ACCEPTED", organisationId: org.id, userId: user.id });

    const expiredUser = await createUser({ status: "INVITED", emailVerified: false });
    const expired = await invite(org.id, expiredUser.id, expiredUser.email, anHourAgo());
    expect(await repos.invitations.consume(expired.tokenHash, new Date())).toBeNull();
  });

  it("is scoped to its organisation", async () => {
    const orgA = await createOrganisation();
    const orgB = await createOrganisation();
    const user = await createUser({ status: "INVITED", emailVerified: false });
    const { invitation } = await invite(orgA.id, user.id, user.email);

    expect(await repos.invitations.findById(orgB.id, invitation.id)).toBeNull();
    expect(await repos.invitations.revoke(orgB.id, invitation.id)).toBe(false);
    expect(await repos.invitations.listPending(orgB.id)).toEqual([]);
    expect(await repos.invitations.findLatestPending(orgB.id, user.id)).toBeNull();

    expect(await repos.invitations.revoke(orgA.id, invitation.id)).toBe(true);
    expect(await repos.invitations.revoke(orgA.id, invitation.id)).toBe(false);
  });
});

describe("roles", () => {
  it("lists the seeded roles with their permissions", async () => {
    const roles = await repos.roles.list();
    expect(roles.map((r) => r.key)).toContain("SUPER_ADMIN");
    const admin = roles.find((r) => r.key === "ADMIN");
    expect(admin?.permissions).not.toContain("users.assign_privileged");
    expect(roles.find((r) => r.key === "SUPER_ADMIN")?.permissions).toContain("users.assign_privileged");
  });

  it("assigns idempotently, revokes, and scopes permissions to the organisation", async () => {
    const orgA = await createOrganisation();
    const orgB = await createOrganisation();
    const user = await createUser();
    const registrar = (await repos.roles.findByKey("REGISTRAR"))!;

    expect(await repos.roles.assign(user.id, registrar.id, orgA.id)).toBe(true);
    expect(await repos.roles.assign(user.id, registrar.id, orgA.id)).toBe(false);
    expect(await repos.roles.roleKeysOf(user.id, orgA.id)).toEqual(["REGISTRAR"]);
    expect([...(await repos.roles.permissionsOf(user.id, orgA.id))].sort()).toEqual(registrar.permissions);
    expect((await repos.roles.permissionsOf(user.id, orgB.id)).size).toBe(0);

    expect(await repos.roles.revoke(user.id, registrar.id, orgB.id)).toBe(false);
    expect(await repos.roles.revoke(user.id, registrar.id, orgA.id)).toBe(true);
    expect(await repos.roles.roleKeysOf(user.id, orgA.id)).toEqual([]);
  });

  it("counts only ACTIVE holders in the organisation", async () => {
    const org = await createOrganisation();
    const active = await createUser();
    const disabled = await createUser({ status: "DISABLED" });
    await assignRole(active.id, "SUPER_ADMIN", org.id);
    await assignRole(disabled.id, "SUPER_ADMIN", org.id);
    expect(await repos.roles.countActiveHolders("SUPER_ADMIN", org.id)).toBe(1);
  });
});

describe("last active SUPER_ADMIN protection", () => {
  const revokeSuperAdmin = (organisationId: string, userId: string, pauseMs = 0) =>
    identityStore.transaction(async (r) => {
      await guardLastSuperAdmin(r, organisationId, userId);
      if (pauseMs) await new Promise((resolve) => setTimeout(resolve, pauseMs));
      const role = (await r.roles.findByKey("SUPER_ADMIN"))!;
      await r.roles.revoke(userId, role.id, organisationId);
    });

  it("refuses to remove the only active SUPER_ADMIN", async () => {
    const org = await createOrganisation();
    const only = await createUser();
    await assignRole(only.id, "SUPER_ADMIN", org.id);
    await expect(revokeSuperAdmin(org.id, only.id)).rejects.toBeInstanceOf(LastSuperAdminError);
    expect(await repos.roles.roleKeysOf(only.id, org.id)).toEqual(["SUPER_ADMIN"]);
  });

  it("serialises concurrent removals so one SUPER_ADMIN always remains", async () => {
    const org = await createOrganisation();
    const a = await createUser();
    const b = await createUser();
    await assignRole(a.id, "SUPER_ADMIN", org.id);
    await assignRole(b.id, "SUPER_ADMIN", org.id);

    // Without the role lock both transactions would count 2 holders and both would revoke.
    const results = await Promise.allSettled([revokeSuperAdmin(org.id, a.id, 300), revokeSuperAdmin(org.id, b.id, 300)]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r) => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(LastSuperAdminError);
    expect(await repos.roles.countActiveHolders("SUPER_ADMIN", org.id)).toBe(1);
  });

  it("does not block changes to users who are not active SUPER_ADMINs", async () => {
    const org = await createOrganisation();
    const admin = await createUser();
    await assignRole(admin.id, "SUPER_ADMIN", org.id);
    const other = await createUser();
    await expect(identityStore.transaction((r) => guardLastSuperAdmin(r, org.id, other.id))).resolves.toBeUndefined();
  });

  it("locks users in a stable order without error", async () => {
    const [u1, u2] = [await createUser(), await createUser()];
    await expect(identityStore.transaction((r) => r.users.lockForUpdate([u2.id, u1.id, u2.id]))).resolves.toBeUndefined();
  });
});
