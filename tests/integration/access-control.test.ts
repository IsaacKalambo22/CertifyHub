import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { findOrganisationIdBySlug, resolveActor } from "@/lib/auth/actor";
import { ALL_PERMISSIONS, ROLES, hasPermissions } from "@/lib/permissions";
import { SEED_ORG_SLUG } from "./support/constants";
import { assignRole, createOrganisation, createUser, removeFixtures } from "./support/fixtures";

afterAll(removeFixtures);

describe("resolveActor: permissions from persisted roles", () => {
  it("resolves the seeded organisation by slug and returns null for an unknown slug", async () => {
    expect(await findOrganisationIdBySlug(SEED_ORG_SLUG)).toEqual(expect.any(String));
    expect(await findOrganisationIdBySlug("it-does-not-exist")).toBeNull();
  });

  it("gives a SUPER_ADMIN every permission in the catalogue", async () => {
    const org = await createOrganisation();
    const user = await createUser();
    await assignRole(user.id, "SUPER_ADMIN", org.id);

    const actor = await resolveActor(user.id, 0, org.id);
    expect([...actor!.permissions].sort()).toEqual([...ALL_PERMISSIONS].sort());
    expect(actor!.roles).toEqual(["SUPER_ADMIN"]);
  });

  it("unions the permissions of several roles", async () => {
    const org = await createOrganisation();
    const user = await createUser();
    await assignRole(user.id, "REGISTRAR", org.id);
    await assignRole(user.id, "RESULTS_OFFICER", org.id);

    const actor = await resolveActor(user.id, 0, org.id);
    const expected = new Set([...ROLES.REGISTRAR.permissions, ...ROLES.RESULTS_OFFICER.permissions]);
    expect([...actor!.permissions].sort()).toEqual([...expected].sort());
    expect(hasPermissions(actor!.permissions, "participants.import", "results.import")).toBe(true);
    expect(hasPermissions(actor!.permissions, "certificates.issue")).toBe(false);
  });

  it("gives a participant an authenticated actor with no administrative permissions", async () => {
    const org = await createOrganisation();
    const user = await createUser();
    await assignRole(user.id, "PARTICIPANT", org.id);

    const actor = await resolveActor(user.id, 0, org.id);
    expect(actor).not.toBeNull();
    expect(actor!.permissions.size).toBe(0);
  });

  it("only counts roles held in the requested organisation (isolation)", async () => {
    const orgA = await createOrganisation();
    const orgB = await createOrganisation();
    const user = await createUser();
    await assignRole(user.id, "ADMIN", orgB.id);
    await assignRole(user.id, "REGISTRAR", orgA.id);

    const inA = await resolveActor(user.id, 0, orgA.id);
    expect(inA!.organisationId).toBe(orgA.id);
    expect(inA!.roles).toEqual(["REGISTRAR"]);
    expect(inA!.permissions.has("users.manage")).toBe(false);

    const inB = await resolveActor(user.id, 0, orgB.id);
    expect(inB!.permissions.has("users.manage")).toBe(true);
  });

  it("applies role removal on the very next resolution", async () => {
    const org = await createOrganisation();
    const user = await createUser();
    const { userId, roleId, organisationId } = await assignRole(user.id, "CERTIFICATION_OFFICER", org.id);
    expect((await resolveActor(user.id, 0, org.id))!.permissions.has("certificates.issue")).toBe(true);

    await db.userRole.delete({ where: { userId_roleId_organisationId: { userId, roleId, organisationId } } });
    expect((await resolveActor(user.id, 0, org.id))!.permissions.has("certificates.issue")).toBe(false);
  });

  it("rejects a duplicate role assignment in the same organisation", async () => {
    const org = await createOrganisation();
    const user = await createUser();
    await assignRole(user.id, "REGISTRAR", org.id);
    await expect(assignRole(user.id, "REGISTRAR", org.id)).rejects.toMatchObject({ code: "P2002" });
  });

  it("removes role assignments when their organisation is deleted", async () => {
    const org = await createOrganisation();
    const user = await createUser();
    await assignRole(user.id, "REGISTRAR", org.id);
    await db.organisation.delete({ where: { id: org.id } });
    expect(await db.userRole.count({ where: { userId: user.id } })).toBe(0);
  });
});

describe("resolveActor: session validity", () => {
  it("returns null for a user that does not exist", async () => {
    const org = await createOrganisation();
    expect(await resolveActor("missing-user-id", 0, org.id)).toBeNull();
  });

  it.each(["DISABLED", "INVITED"] as const)("returns null for a %s user", async (status) => {
    const org = await createOrganisation();
    const user = await createUser({ status });
    await assignRole(user.id, "ADMIN", org.id);
    expect(await resolveActor(user.id, 0, org.id)).toBeNull();
  });

  it("rejects a session as soon as its user is deactivated", async () => {
    const org = await createOrganisation();
    const user = await createUser();
    await assignRole(user.id, "ADMIN", org.id);
    expect(await resolveActor(user.id, 0, org.id)).not.toBeNull();

    await db.user.update({ where: { id: user.id }, data: { status: "DISABLED" } });
    expect(await resolveActor(user.id, 0, org.id)).toBeNull();

    await db.user.update({ where: { id: user.id }, data: { status: "ACTIVE" } });
    expect(await resolveActor(user.id, 0, org.id)).not.toBeNull();
  });

  it("invalidates older sessions when the session version is incremented", async () => {
    const org = await createOrganisation();
    const user = await createUser();
    await assignRole(user.id, "ADMIN", org.id);

    const bumped = await db.user.update({
      where: { id: user.id },
      data: { sessionVersion: { increment: 1 } },
    });

    expect(await resolveActor(user.id, 0, org.id)).toBeNull(); // token issued before the bump
    expect(await resolveActor(user.id, bumped.sessionVersion, org.id)).not.toBeNull(); // fresh sign-in
    expect(await resolveActor(user.id, -1, org.id)).toBeNull(); // token without a version claim
  });
});
