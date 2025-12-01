import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { resolveActor } from "@/lib/auth/actor";
import { ForbiddenError } from "@/lib/errors";
import type { RoleKey } from "@/lib/permissions";
import {
  changeUserRole,
  getRoleForAdmin,
  getUserForAdmin,
  grantableRoles,
  inviteUser,
  listRolesForAdmin,
  listUsers,
  resendInvitation,
  setUserStatus,
  USERS_PAGE_SIZE,
} from "@/modules/identity/server";
import { assignRole, createOrganisation, createUser, fixtureEmail, removeFixtures } from "./support/fixtures";
import { testIdentityDeps } from "./support/identity-deps";

afterAll(removeFixtures);

const noIp = { ip: null };

async function orgWith(actorRole: RoleKey = "SUPER_ADMIN") {
  const env = testIdentityDeps();
  const org = await createOrganisation();
  const manager = await createUser();
  await assignRole(manager.id, actorRole, org.id);
  return { ...env, org, manager, actor: { userId: manager.id, organisationId: org.id } };
}

async function member(orgId: string, role: RoleKey, options: Parameters<typeof createUser>[0] = {}) {
  const user = await createUser({ password: "member passphrase", ...options });
  await assignRole(user.id, role, orgId);
  return user;
}

describe("listing users", () => {
  it("lists only members of the actor's organisation, with search, filters and pagination", async () => {
    const { deps, org, actor } = await orgWith();
    const alice = await member(org.id, "REGISTRAR", { email: fixtureEmail("alice") });
    await member(org.id, "PARTICIPANT", { status: "DISABLED" });
    const elsewhere = await createOrganisation();
    const outsider = await member(elsewhere.id, "REGISTRAR");

    const all = await listUsers(deps, actor, {});
    expect(all.total).toBe(3);
    expect(all.items.map((u) => u.id)).not.toContain(outsider.id);

    expect((await listUsers(deps, actor, { query: "ALICE" })).items.map((u) => u.id)).toEqual([alice.id]);
    expect((await listUsers(deps, actor, { roleKey: "REGISTRAR" })).items.map((u) => u.id)).toEqual([alice.id]);
    expect((await listUsers(deps, actor, { status: "DISABLED" })).total).toBe(1);
    expect((await listUsers(deps, actor, { roleKey: "REGISTRAR" })).items[0].roleKeys).toEqual(["REGISTRAR"]);
  });

  it("includes invited users and paginates", async () => {
    const { deps, org, actor } = await orgWith();
    for (let i = 0; i < USERS_PAGE_SIZE; i++) await member(org.id, "PARTICIPANT");
    await inviteUser(deps, actor, { firstName: "In", lastName: "Vited", email: fixtureEmail("inv"), roleKeys: ["PARTICIPANT"] }, { organisationId: org.id, ip: null });

    const first = await listUsers(deps, actor, { page: 1 });
    const second = await listUsers(deps, actor, { page: 2 });
    expect(first.total).toBe(USERS_PAGE_SIZE + 2);
    expect(first.items).toHaveLength(USERS_PAGE_SIZE);
    expect(second.items).toHaveLength(2);
    expect(first.pageCount).toBe(2);
    expect(new Set([...first.items, ...second.items].map((u) => u.id)).size).toBe(USERS_PAGE_SIZE + 2);
    expect((await listUsers(deps, actor, { status: "INVITED" })).total).toBe(1);
  });

  it("refuses actors without users.manage", async () => {
    const { deps, actor } = await orgWith("REGISTRAR");
    await expect(listUsers(deps, actor, {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listRolesForAdmin(deps, actor)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("viewing a user", () => {
  it("returns null for users outside the organisation and marks what the actor may do", async () => {
    const { deps, org, actor } = await orgWith("ADMIN");
    const outsider = await member((await createOrganisation()).id, "REGISTRAR");
    expect(await getUserForAdmin(deps, actor, outsider.id)).toBeNull();

    const registrar = await member(org.id, "REGISTRAR");
    const view = (await getUserForAdmin(deps, actor, registrar.id))!;
    const grantable = Object.fromEntries(view.roles.map((r) => [r.key, r.grantable]));
    expect(grantable).toMatchObject({ REGISTRAR: true, PARTICIPANT: true, ADMIN: false, SUPER_ADMIN: false });
    expect(view.canChangeStatus).toBe(true);

    const superAdmin = await member(org.id, "SUPER_ADMIN");
    expect((await getUserForAdmin(deps, actor, superAdmin.id))!.canChangeStatus).toBe(false);

    const self = (await getUserForAdmin(deps, actor, actor.userId))!;
    expect(self.isSelf).toBe(true);
    expect(self.canChangeStatus).toBe(false);
    expect(self.roles.every((r) => !r.grantable)).toBe(true);
  });

  it("lists grantable roles for the invite form", async () => {
    const admin = await orgWith("ADMIN");
    const keys = (await grantableRoles(admin.deps, admin.actor)).filter((r) => r.grantable).map((r) => r.key);
    expect(keys).not.toContain("ADMIN");
    expect(keys).not.toContain("SUPER_ADMIN");
    expect(keys).toContain("REGISTRAR");
  });
});

describe("changing roles", () => {
  it("assigns and revokes within the grant policy, idempotently, with audit", async () => {
    const { deps, org, actor } = await orgWith();
    const user = await member(org.id, "PARTICIPANT");

    expect(await changeUserRole(deps, actor, { userId: user.id, roleKey: "ADMIN", grant: true }, noIp)).toEqual({ status: "assigned" });
    expect(await changeUserRole(deps, actor, { userId: user.id, roleKey: "ADMIN", grant: true }, noIp)).toEqual({ status: "unchanged" });
    expect([...(await resolveActor(user.id, user.sessionVersion, org.id))!.roles].sort()).toEqual(["ADMIN", "PARTICIPANT"]);
    expect(await changeUserRole(deps, actor, { userId: user.id, roleKey: "ADMIN", grant: false }, noIp)).toEqual({ status: "revoked" });

    const audit = await db.auditLog.findMany({ where: { organisationId: org.id, entityId: user.id }, orderBy: { at: "asc" } });
    expect(audit.map((a) => [a.action, a.actorId, a.metadata])).toEqual([
      ["user.role_assigned", actor.userId, { roleKey: "ADMIN" }],
      ["user.role_revoked", actor.userId, { roleKey: "ADMIN" }],
    ]);
  });

  it("blocks escalation, self-changes, other organisations and unknown roles", async () => {
    const { deps, org, actor } = await orgWith("ADMIN");
    const user = await member(org.id, "PARTICIPANT");

    for (const roleKey of ["ADMIN", "SUPER_ADMIN"]) {
      expect(await changeUserRole(deps, actor, { userId: user.id, roleKey, grant: true }, noIp)).toMatchObject({ status: "role_not_allowed" });
    }
    expect(await changeUserRole(deps, actor, { userId: actor.userId, roleKey: "REGISTRAR", grant: true }, noIp)).toMatchObject({
      status: "role_not_allowed",
      reason: "SELF_ROLE_CHANGE",
    });
    expect(await changeUserRole(deps, actor, { userId: actor.userId, roleKey: "ADMIN", grant: false }, noIp)).toMatchObject({
      reason: "SELF_ROLE_CHANGE",
    });

    const outsider = await member((await createOrganisation()).id, "PARTICIPANT");
    expect(await changeUserRole(deps, actor, { userId: outsider.id, roleKey: "REGISTRAR", grant: true }, noIp)).toEqual({ status: "not_found" });
    expect(await db.userRole.count({ where: { userId: outsider.id, organisationId: org.id } })).toBe(0);
    expect(await changeUserRole(deps, actor, { userId: user.id, roleKey: "NOPE", grant: true }, noIp)).toEqual({ status: "not_found" });

    // A forged organisation id: the actor holds no roles there.
    await expect(
      changeUserRole(deps, { userId: actor.userId, organisationId: outsider.id }, { userId: user.id, roleKey: "REGISTRAR", grant: true }, noIp),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("two SUPER_ADMINs demoting each other at once leave exactly one", async () => {
    const { deps, org } = await orgWith(); // the setup's manager is a third SUPER_ADMIN; disable it to make two
    const a = await member(org.id, "SUPER_ADMIN");
    const b = await member(org.id, "SUPER_ADMIN");
    await db.user.updateMany({ where: { id: { notIn: [a.id, b.id] }, roles: { some: { organisationId: org.id, role: { key: "SUPER_ADMIN" } } } }, data: { status: "DISABLED" } });

    // A second role each, so only the last-SUPER_ADMIN guard can refuse.
    for (const u of [a, b]) await assignRole(u.id, "REGISTRAR", org.id);
    const results = await Promise.allSettled([
      changeUserRole(deps, { userId: a.id, organisationId: org.id }, { userId: b.id, roleKey: "SUPER_ADMIN", grant: false }, noIp),
      changeUserRole(deps, { userId: b.id, organisationId: org.id }, { userId: a.id, roleKey: "SUPER_ADMIN", grant: false }, noIp),
    ]);
    const revoked = results.filter((r) => r.status === "fulfilled" && r.value.status === "revoked");
    expect(revoked).toHaveLength(1);
    expect(await db.userRole.count({ where: { organisationId: org.id, role: { key: "SUPER_ADMIN" }, user: { status: "ACTIVE" } } })).toBe(1);
  });

  it("refuses to revoke the only role of someone never invited, also when two revokes race", async () => {
    const { deps, org, actor } = await orgWith();
    const user = await member(org.id, "REGISTRAR");
    const revoke = (roleKey: string) => changeUserRole(deps, actor, { userId: user.id, roleKey, grant: false }, noIp);
    expect(await revoke("REGISTRAR")).toEqual({ status: "last_role" });
    expect(await revoke("ADMIN")).toEqual({ status: "unchanged" }); // not held

    await assignRole(user.id, "RESULTS_OFFICER", org.id);
    const results = await Promise.all([revoke("REGISTRAR"), revoke("RESULTS_OFFICER")]);
    expect(results.map((r) => r.status).sort()).toEqual(["last_role", "revoked"]);
    expect(await getUserForAdmin(deps, actor, user.id)).not.toBeNull();
    expect(await db.auditLog.count({ where: { organisationId: org.id, action: "user.role_revoked" } })).toBe(1);
  });

  it("allows revoking every role of an invited user, who stays in the organisation", async () => {
    const { deps, org, actor } = await orgWith();
    const invited = await inviteUser(deps, actor, { firstName: "I", lastName: "V", email: fixtureEmail("last"), roleKeys: ["REGISTRAR"] }, { organisationId: org.id, ip: null });
    if (invited.status !== "invited") throw new Error("invite failed");
    expect(await changeUserRole(deps, actor, { userId: invited.userId, roleKey: "REGISTRAR", grant: false }, noIp)).toEqual({ status: "revoked" });
    expect((await getUserForAdmin(deps, actor, invited.userId))?.user.roleKeys).toEqual([]);
  });
});

describe("changing status", () => {
  it("disables a member: sessions end, pending invitations are revoked, audited; re-enabling works", async () => {
    const { deps, org, actor } = await orgWith();
    const user = await member(org.id, "REGISTRAR");

    expect(await setUserStatus(deps, actor, { userId: user.id, status: "DISABLED" }, noIp)).toEqual({ status: "changed", from: "ACTIVE", to: "DISABLED" });
    expect(await resolveActor(user.id, user.sessionVersion, org.id)).toBeNull();
    expect(await setUserStatus(deps, actor, { userId: user.id, status: "DISABLED" }, noIp)).toEqual({ status: "unchanged" });
    expect(await setUserStatus(deps, actor, { userId: user.id, status: "ACTIVE" }, noIp)).toMatchObject({ status: "changed", to: "ACTIVE" });

    const actions = (await db.auditLog.findMany({ where: { organisationId: org.id, entityId: user.id }, orderBy: { at: "asc" } })).map((a) => a.action);
    expect(actions).toEqual(["user.status_changed", "user.sessions_revoked", "user.status_changed", "user.sessions_revoked"]);

    const invited = await inviteUser(deps, actor, { firstName: "I", lastName: "V", email: fixtureEmail("dis"), roleKeys: ["PARTICIPANT"] }, { organisationId: org.id, ip: null });
    if (invited.status !== "invited") throw new Error("invite failed");
    expect(await setUserStatus(deps, actor, { userId: invited.userId, status: "DISABLED" }, noIp)).toMatchObject({ status: "changed" });
    expect((await db.invitation.findUniqueOrThrow({ where: { id: invited.invitationId } })).status).toBe("REVOKED");
    // Never set a password: re-enabling restores INVITED (never ACTIVE), and a new invitation can then be sent.
    expect(await setUserStatus(deps, actor, { userId: invited.userId, status: "ACTIVE" }, noIp)).toEqual({ status: "changed", from: "DISABLED", to: "INVITED" });
    expect((await db.user.findUniqueOrThrow({ where: { id: invited.userId } })).status).toBe("INVITED");
    expect(await setUserStatus(deps, actor, { userId: invited.userId, status: "ACTIVE" }, noIp)).toEqual({ status: "unchanged" });
    expect(await resendInvitation(deps, actor, invited.userId, { organisationId: org.id, ip: null })).toMatchObject({ status: "resent" });
    const view = await getUserForAdmin(deps, actor, invited.userId);
    expect(view?.invitation).not.toBeNull();
    expect(view?.invitationIds).toHaveLength(2);
    expect(view?.invitationIds).toContain(invited.invitationId);
  });

  it("refuses self, outsiders, and targets holding roles the actor can't manage", async () => {
    const { deps, org, actor } = await orgWith("ADMIN");
    expect(await setUserStatus(deps, actor, { userId: actor.userId, status: "DISABLED" }, noIp)).toEqual({ status: "self" });

    const superAdmin = await member(org.id, "SUPER_ADMIN");
    expect(await setUserStatus(deps, actor, { userId: superAdmin.id, status: "DISABLED" }, noIp)).toMatchObject({ status: "role_not_allowed" });
    const otherAdmin = await member(org.id, "ADMIN");
    expect(await setUserStatus(deps, actor, { userId: otherAdmin.id, status: "DISABLED" }, noIp)).toMatchObject({ status: "role_not_allowed" });

    const outsider = await member((await createOrganisation()).id, "PARTICIPANT");
    expect(await setUserStatus(deps, actor, { userId: outsider.id, status: "DISABLED" }, noIp)).toEqual({ status: "not_found" });
  });

  it("two SUPER_ADMINs disabling each other at once leave one active", async () => {
    const { deps, org, manager } = await orgWith();
    const other = await member(org.id, "SUPER_ADMIN");
    const results = await Promise.allSettled([
      setUserStatus(deps, { userId: manager.id, organisationId: org.id }, { userId: other.id, status: "DISABLED" }, noIp),
      setUserStatus(deps, { userId: other.id, organisationId: org.id }, { userId: manager.id, status: "DISABLED" }, noIp),
    ]);
    expect(results.filter((r) => r.status === "fulfilled" && r.value.status === "changed")).toHaveLength(1);
    expect(await db.userRole.count({ where: { organisationId: org.id, role: { key: "SUPER_ADMIN" }, user: { status: "ACTIVE" } } })).toBe(1);
  });
});

describe("roles (read-only)", () => {
  it("lists roles with member counts and members with what the actor may revoke", async () => {
    const { deps, org, actor } = await orgWith("ADMIN");
    await member(org.id, "REGISTRAR");
    await member(org.id, "REGISTRAR");
    const roles = await listRolesForAdmin(deps, actor);
    expect(roles.find((r) => r.key === "REGISTRAR")?.memberCount).toBe(2);
    expect(roles.find((r) => r.key === "ADMIN")?.memberCount).toBe(1);

    const admins = (await getRoleForAdmin(deps, actor, "ADMIN"))!;
    expect(admins.members.map((m) => [m.id, m.canRevoke])).toEqual([[actor.userId, false]]);
    expect((await getRoleForAdmin(deps, actor, "REGISTRAR"))!.members.every((m) => m.canRevoke)).toBe(true);
    expect(await getRoleForAdmin(deps, actor, "NOPE")).toBeNull();
  });
});
