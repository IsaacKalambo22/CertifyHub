import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { verifyPassword } from "@/infrastructure/security/password";
import { ForbiddenError } from "@/lib/errors";
import type { RoleKey } from "@/lib/permissions";
import { authenticateWithPassword } from "@/modules/identity/application/authenticate";
import {
  acceptInvitation,
  inviteUser,
  previewInvitation,
  resendInvitation,
  revokeInvitation,
} from "@/modules/identity/server";
import { assignRole, createOrganisation, createUser, fixtureEmail, removeFixtures } from "./support/fixtures";
import { testIdentityDeps } from "./support/identity-deps";

afterAll(removeFixtures);

const PASSWORD = "invited user passphrase";
const NEW_PASSWORD = { password: PASSWORD, confirmPassword: PASSWORD };
const noIp = { ip: null };

async function setup(actorRole: RoleKey = "SUPER_ADMIN") {
  const env = testIdentityDeps();
  const org = await createOrganisation();
  const manager = await createUser();
  await assignRole(manager.id, actorRole, org.id);
  const actor = { userId: manager.id, organisationId: org.id };
  const ctx = { organisationId: org.id, ip: null };
  return { ...env, org, manager, actor, ctx };
}

const invitee = (roleKeys: string[], email = fixtureEmail("invitee")) => ({ firstName: "Ivy", lastName: "Invitee", email, roleKeys });

describe("inviteUser", () => {
  it("creates an INVITED user with the roles and a 7-day invitation, emails a link, and audits", async () => {
    const { deps, mailer, org, actor, ctx } = await setup();
    const input = invitee(["ADMIN", "REGISTRAR"]);

    const result = await inviteUser(deps, actor, input, ctx);
    expect(result).toMatchObject({ status: "invited", emailSent: true });
    if (result.status !== "invited") return;

    const user = await db.user.findUniqueOrThrow({ where: { id: result.userId }, include: { roles: { include: { role: true } } } });
    expect(user).toMatchObject({ status: "INVITED", emailVerified: null, passwordHash: null, email: input.email });
    expect(user.roles.map((r) => r.role.key).sort()).toEqual(["ADMIN", "REGISTRAR"]);
    expect(user.roles.every((r) => r.organisationId === org.id)).toBe(true);

    const invitation = await db.invitation.findUniqueOrThrow({ where: { id: result.invitationId } });
    expect(invitation).toMatchObject({ status: "PENDING", organisationId: org.id, invitedById: actor.userId });
    const days = (invitation.expiresAt.getTime() - invitation.createdAt.getTime()) / 86_400_000;
    expect(days).toBeCloseTo(7, 1);

    const message = mailer.last(input.email)!;
    expect(message.template).toBe("invitation");
    expect(message.text).toContain(`/accept-invitation/open?token=${mailer.tokenFor(input.email)}`);
    expect(message.subject).toContain(org.name);

    const audit = await db.auditLog.findMany({ where: { organisationId: org.id }, orderBy: { at: "asc" } });
    expect(audit.map((a) => a.action)).toEqual(["invitation.created", "user.role_assigned", "user.role_assigned"]);
    expect(audit[0].metadata).toMatchObject({ invitationId: invitation.id, roleKeys: ["ADMIN", "REGISTRAR"] });
    expect(JSON.stringify(audit)).not.toContain(mailer.tokenFor(input.email));
  });

  it("does not let an INVITED user sign in before accepting", async () => {
    const { deps, actor, ctx } = await setup();
    const input = invitee(["REGISTRAR"]);
    await inviteUser(deps, actor, input, ctx);
    expect(await authenticateWithPassword({ email: input.email, password: PASSWORD })).toBeNull();
  });

  it("enforces the grant policy: an ADMIN cannot invite ADMIN or SUPER_ADMIN", async () => {
    const { deps, actor, ctx } = await setup("ADMIN");
    for (const role of ["ADMIN", "SUPER_ADMIN"]) {
      const input = invitee([role]);
      expect(await inviteUser(deps, actor, input, ctx)).toEqual({
        status: "role_not_allowed",
        roleKey: role,
        reason: "PRIVILEGED_ROLE_REQUIRES_PERMISSION",
      });
      expect(await db.user.count({ where: { email: input.email } })).toBe(0);
    }
    expect((await inviteUser(deps, actor, invitee(["REGISTRAR", "PARTICIPANT"]), ctx)).status).toBe("invited");
  });

  it("refuses actors without users.manage, unverified actors and actors from another organisation", async () => {
    const registrar = await setup("REGISTRAR");
    await expect(inviteUser(registrar.deps, registrar.actor, invitee(["PARTICIPANT"]), registrar.ctx)).rejects.toBeInstanceOf(ForbiddenError);

    const { deps, ctx, manager, org } = await setup();
    await db.user.update({ where: { id: manager.id }, data: { emailVerified: null } });
    await expect(inviteUser(deps, { userId: manager.id, organisationId: org.id }, invitee(["PARTICIPANT"]), ctx)).rejects.toBeInstanceOf(ForbiddenError);

    // A SUPER_ADMIN of one organisation acting on another (forged organisationId).
    const other = await setup();
    const elsewhere = await createOrganisation();
    await expect(
      inviteUser(other.deps, { userId: other.manager.id, organisationId: elsewhere.id }, invitee(["PARTICIPANT"]), other.ctx),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("re-reads the actor's permissions instead of trusting the caller", async () => {
    const { deps, actor, ctx, manager, org } = await setup("ADMIN");
    await db.userRole.deleteMany({ where: { userId: manager.id, organisationId: org.id } });
    await expect(inviteUser(deps, actor, invitee(["PARTICIPANT"]), ctx)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects unknown roles, existing addresses and invalid input", async () => {
    const { deps, actor, ctx } = await setup();
    expect(await inviteUser(deps, actor, invitee(["NO_SUCH_ROLE"]), ctx)).toEqual({ status: "unknown_role", roleKey: "NO_SUCH_ROLE" });

    const existing = await createUser();
    expect(await inviteUser(deps, actor, invitee(["PARTICIPANT"], existing.email), ctx)).toEqual({ status: "email_in_use" });

    const invalid = await inviteUser(deps, actor, { email: "nope", firstName: "", lastName: "", roleKeys: [] }, ctx);
    expect(invalid.status).toBe("invalid");
  });

  it("keeps the invitation and audits when the email can't be sent", async () => {
    const { deps, mailer, actor, ctx, org } = await setup();
    mailer.fail = true;
    const result = await inviteUser(deps, actor, invitee(["PARTICIPANT"]), ctx);
    expect(result).toMatchObject({ status: "invited", emailSent: false });
    expect(await db.auditLog.count({ where: { organisationId: org.id, action: "email.delivery_failed" } })).toBe(1);
  });
});

describe("accepting an invitation", () => {
  async function invited(roles: string[] = ["REGISTRAR"]) {
    const env = await setup();
    const input = invitee(roles);
    const result = await inviteUser(env.deps, env.actor, input, env.ctx);
    if (result.status !== "invited") throw new Error("invite failed");
    return { ...env, input, result, token: env.mailer.tokenFor(input.email) };
  }

  it("previews, then activates the account, verifies the email and audits", async () => {
    const { deps, org, input, result, token } = await invited();

    expect(await previewInvitation(deps, token)).toMatchObject({ email: input.email, firstName: "Ivy", organisationName: org.name });

    expect(await acceptInvitation(deps, token, NEW_PASSWORD, noIp)).toEqual({ status: "accepted", email: input.email });

    const user = await db.user.findUniqueOrThrow({ where: { id: result.userId } });
    expect(user.status).toBe("ACTIVE");
    expect(user.emailVerified).toBeInstanceOf(Date);
    expect(await verifyPassword(user.passwordHash!, PASSWORD)).toBe(true);
    expect(await authenticateWithPassword({ email: input.email, password: PASSWORD })).toMatchObject({ id: user.id });

    const actions = (await db.auditLog.findMany({ where: { organisationId: org.id, actorId: user.id }, orderBy: { at: "asc" } })).map((a) => a.action);
    expect(actions).toEqual(["invitation.accepted", "user.status_changed", "user.email_verified"]);

    expect(await previewInvitation(deps, token)).toBeNull();
    expect(await acceptInvitation(deps, token, NEW_PASSWORD, noIp)).toEqual({ status: "invalid_token" });
  });

  it("validates the password without consuming the link", async () => {
    const { deps, token } = await invited();
    const result = await acceptInvitation(deps, token, { password: "short", confirmPassword: "short" }, noIp);
    expect(result.status).toBe("invalid");
    expect(await previewInvitation(deps, token)).not.toBeNull();
  });

  it("refuses a common password without consuming the link", async () => {
    const { deps, token } = await invited();
    expect(await acceptInvitation(deps, token, { password: "Qwertyuiop", confirmPassword: "Qwertyuiop" }, noIp)).toEqual({
      status: "invalid",
      fieldErrors: { password: ["This password is too common and easy to guess. Choose a different one."] },
    });
    expect(await acceptInvitation(deps, token, NEW_PASSWORD, noIp)).toMatchObject({ status: "accepted" });
  });

  it("accepts exactly once under concurrency", async () => {
    const { deps, token } = await invited();
    const results = await Promise.all(Array.from({ length: 4 }, () => acceptInvitation(deps, token, NEW_PASSWORD, noIp)));
    expect(results.filter((r) => r.status === "accepted")).toHaveLength(1);
  });

  it("rejects expired links", async () => {
    const { deps, token, setNow } = await invited();
    setNow(new Date(Date.now() + 8 * 24 * 60 * 60 * 1000));
    expect(await previewInvitation(deps, token)).toBeNull();
    expect(await acceptInvitation(deps, token, NEW_PASSWORD, noIp)).toEqual({ status: "invalid_token" });
  });

  it("resend issues a new link, kills the old one, and stays inside the organisation", async () => {
    const { deps, mailer, actor, ctx, input, result, token, org } = await invited();

    const resent = await resendInvitation(deps, actor, result.userId, ctx);
    expect(resent).toMatchObject({ status: "resent", emailSent: true });
    const fresh = mailer.tokenFor(input.email);
    expect(fresh).not.toBe(token);
    expect(await previewInvitation(deps, token)).toBeNull();
    expect(await db.auditLog.count({ where: { organisationId: org.id, action: "invitation.resent" } })).toBe(1);

    const outsider = await setup();
    expect(await resendInvitation(outsider.deps, outsider.actor, result.userId, outsider.ctx)).toEqual({ status: "not_found" });

    expect(await acceptInvitation(deps, fresh, NEW_PASSWORD, noIp)).toMatchObject({ status: "accepted" });
    expect(await resendInvitation(deps, actor, result.userId, ctx)).toEqual({ status: "not_found" });
  });

  it("an ADMIN cannot resend an invitation that carries the ADMIN role", async () => {
    const { result, org, deps, ctx } = await invited(["ADMIN"]);
    const admin = await createUser();
    await assignRole(admin.id, "ADMIN", org.id);
    expect(await resendInvitation(deps, { userId: admin.id, organisationId: org.id }, result.userId, ctx)).toMatchObject({
      status: "role_not_allowed",
      roleKey: "ADMIN",
    });
  });

  it.each(["ADMIN", "SUPER_ADMIN"])("an ADMIN cannot revoke an invitation that carries the %s role", async (roleKey) => {
    const { result, org, deps, ctx, token } = await invited([roleKey, "REGISTRAR"]);
    const admin = await createUser();
    await assignRole(admin.id, "ADMIN", org.id);
    expect(await revokeInvitation(deps, { userId: admin.id, organisationId: org.id }, result.invitationId, ctx)).toMatchObject({
      status: "role_not_allowed",
      roleKey,
    });
    expect(await previewInvitation(deps, token)).not.toBeNull();
    expect(await db.auditLog.count({ where: { organisationId: org.id, action: "invitation.revoked" } })).toBe(0);
  });

  it("revoked invitations can't be accepted; revoking is organisation-scoped", async () => {
    const { deps, actor, ctx, result, token } = await invited();

    const outsider = await setup();
    expect(await revokeInvitation(outsider.deps, outsider.actor, result.invitationId, outsider.ctx)).toEqual({ status: "not_found" });
    expect(await previewInvitation(deps, token)).not.toBeNull();

    expect(await revokeInvitation(deps, actor, result.invitationId, ctx)).toEqual({ status: "revoked" });
    expect(await acceptInvitation(deps, token, NEW_PASSWORD, noIp)).toEqual({ status: "invalid_token" });
  });

  it("a revoked invitee can be sent a new invitation, which works; outsiders still can't", async () => {
    const { deps, mailer, org, actor, ctx, result, input, token } = await invited();
    expect(await revokeInvitation(deps, actor, result.invitationId, ctx)).toEqual({ status: "revoked" });

    const outsider = await setup();
    expect(await resendInvitation(outsider.deps, outsider.actor, result.userId, outsider.ctx)).toEqual({ status: "not_found" });

    expect(await resendInvitation(deps, actor, result.userId, ctx)).toMatchObject({ status: "resent", emailSent: true });
    const fresh = mailer.tokenFor(input.email);
    expect(fresh).not.toBe(token);
    const audit = await db.auditLog.findFirstOrThrow({ where: { organisationId: org.id, action: "invitation.resent" } });
    expect(audit.metadata).not.toHaveProperty("supersededInvitationId");
    expect(await acceptInvitation(deps, fresh, NEW_PASSWORD, noIp)).toMatchObject({ status: "accepted" });
  });
});
