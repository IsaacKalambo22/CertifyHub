import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { ForbiddenError } from "@/lib/errors";
import type { RoleKey } from "@/lib/permissions";
import { countAuditEntries, listRecentActivity, recordAudit } from "@/modules/audit";
import { getUserOverview, inviteUser, OVERVIEW_DAYS } from "@/modules/identity/server";
import { assignRole, createOrganisation, createUser, fixtureEmail, removeFixtures } from "./support/fixtures";
import { testIdentityDeps } from "./support/identity-deps";

afterAll(removeFixtures);

const DAY = 24 * 60 * 60 * 1000;

async function orgWith(role: RoleKey = "ADMIN") {
  const env = testIdentityDeps();
  const org = await createOrganisation();
  const admin = await createUser();
  await assignRole(admin.id, role, org.id);
  return { ...env, org, admin, actor: { userId: admin.id, organisationId: org.id } };
}

async function member(organisationId: string, options: Parameters<typeof createUser>[0] = {}, createdAt?: Date) {
  const user = await createUser(options);
  await assignRole(user.id, "PARTICIPANT", organisationId);
  if (createdAt) await db.user.update({ where: { id: user.id }, data: { createdAt } });
  return user;
}

describe("getUserOverview", () => {
  it("counts this organisation's members by status, per day, and nobody else's", async () => {
    const { deps, org, actor, setNow } = await orgWith();
    const now = new Date();
    setNow(now);
    const dayStart = Math.floor(now.getTime() / DAY) * DAY;
    await member(org.id, { emailVerified: false });
    await member(org.id, { status: "DISABLED", emailVerified: false });
    await member(org.id, {}, new Date(dayStart - 1)); // the last moment of yesterday, UTC
    await member(org.id, {}, new Date(dayStart - 60 * DAY));
    await member((await createOrganisation()).id);

    const overview = await getUserOverview(deps, actor);
    expect(overview).toMatchObject({ total: 5, active: 4, disabled: 1, unverified: 1, invitations: { usable: 0, expiringSoon: 0, expired: 0 } });
    expect(overview.newPerDay).toHaveLength(OVERVIEW_DAYS);
    expect(overview.newPerDay.slice(-2).map((d) => d.count)).toEqual([1, 3]);
    expect(overview.newPerDay.at(-1)!.day).toBe(now.toISOString().slice(0, 10));
    expect(overview.newPerDay.reduce((sum, d) => sum + d.count, 0)).toBe(4);
  });

  it("follows an invitation from open, to expiring soon, to expired", async () => {
    const { deps, actor, setNow } = await orgWith();
    const ctx = { organisationId: actor.organisationId, ip: null };
    const invited = await inviteUser(deps, actor, { firstName: "In", lastName: "Vited", email: fixtureEmail("open"), roleKeys: ["PARTICIPANT"] }, ctx);
    expect(invited.status).toBe("invited");
    const at = async (days: number) => {
      setNow(new Date(Date.now() + days * DAY));
      return (await getUserOverview(deps, actor)).invitations;
    };
    expect(await at(0)).toEqual({ usable: 1, expiringSoon: 0, expired: 0 });
    expect(await at(6)).toEqual({ usable: 1, expiringSoon: 1, expired: 0 });
    expect(await at(8)).toEqual({ usable: 0, expiringSoon: 0, expired: 1 });
  });

  it("refuses staff without users.manage", async () => {
    const { deps, actor } = await orgWith("REGISTRAR");
    await expect(getUserOverview(deps, actor)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("recent activity", () => {
  it("names people, leaves out sign-ins, and stays inside the organisation", async () => {
    const { deps, org, admin, actor } = await orgWith();
    const other = await orgWith();
    const email = fixtureEmail("subject");
    await inviteUser(deps, actor, { firstName: "Sub", lastName: "Ject", email, roleKeys: ["PARTICIPANT"] }, { organisationId: org.id, ip: null });
    const signIn = { organisationId: org.id, actorId: null, entityType: "User", entityId: admin.id, metadata: {} } as const;
    await recordAudit(db, { ...signIn, action: "user.sign_in_failed" });

    const entries = await listRecentActivity(org.id, 10);
    const invitation = entries.find((e) => e.action === "invitation.created");
    expect(invitation).toMatchObject({ actor: { id: admin.id }, subject: { email, name: "Sub Ject" } });
    expect(entries.some((e) => e.action.startsWith("user.sign"))).toBe(false);
    expect(await listRecentActivity(other.org.id, 10)).toEqual([]);

    expect(await countAuditEntries(org.id, "user.sign_in_failed", new Date(Date.now() - DAY))).toBe(1);
    expect(await countAuditEntries(org.id, "user.sign_in_failed", new Date(Date.now() + DAY))).toBe(0);
    expect(await countAuditEntries(other.org.id, "user.sign_in_failed", new Date(0))).toBe(0);
  });
});
