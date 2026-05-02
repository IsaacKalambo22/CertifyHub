import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { resolveActor } from "@/lib/auth/actor";
import { signOutEverywhere, updateProfile } from "@/modules/identity/server";
import { createOrganisation, createUser, removeFixtures } from "./support/fixtures";
import { testIdentityDeps } from "./support/identity-deps";

afterAll(removeFixtures);

describe("updateProfile", () => {
  it("updates the name and display name, auditing only the fields that changed", async () => {
    const { deps } = testIdentityDeps();
    const org = await createOrganisation();
    const user = await createUser();
    const actor = { userId: user.id, organisationId: org.id };

    expect(await updateProfile(deps, actor, { firstName: " Grace ", lastName: "User" }, { ip: null })).toEqual({
      status: "updated",
      fields: ["firstName"],
    });
    expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ firstName: "Grace", lastName: "User", name: "Grace User" });
    expect(await updateProfile(deps, actor, { firstName: "Grace", lastName: "User" }, { ip: null })).toEqual({ status: "unchanged" });

    const audit = await db.auditLog.findMany({ where: { organisationId: org.id } });
    expect(audit.map((a) => [a.action, a.metadata])).toEqual([["user.profile_updated", { fields: ["firstName"] }]]);
  });

  it("rejects invalid names and never touches other fields", async () => {
    const { deps } = testIdentityDeps();
    const org = await createOrganisation();
    const user = await createUser();
    const result = await updateProfile(
      deps,
      { userId: user.id, organisationId: org.id },
      { firstName: "", lastName: "x".repeat(101), email: "attacker@x.test", status: "ACTIVE" },
      { ip: null },
    );
    expect(result.status).toBe("invalid");
    expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ email: user.email, firstName: "Integration" });
  });
});

describe("signOutEverywhere", () => {
  it("invalidates every existing session and audits the request", async () => {
    const { deps } = testIdentityDeps();
    const org = await createOrganisation();
    const user = await createUser();

    await signOutEverywhere(deps, { userId: user.id, organisationId: org.id }, { ip: null });

    expect(await resolveActor(user.id, user.sessionVersion, org.id)).toBeNull();
    expect(await db.auditLog.findFirst({ where: { organisationId: org.id } })).toMatchObject({
      action: "user.sessions_revoked",
      metadata: { reason: "user_request" },
    });
  });
});
