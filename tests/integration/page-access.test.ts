import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { decidePageAccess } from "@/lib/auth/page-access";
import type { RoleKey } from "@/lib/permissions";
import { assignRole, createOrganisation, createUser, removeFixtures } from "./support/fixtures";

afterAll(removeFixtures);

async function signedIn(role: RoleKey, options: Parameters<typeof createUser>[0] = {}) {
  const org = await createOrganisation();
  const user = await createUser(options);
  await assignRole(user.id, role, org.id);
  const claim = { userId: user.id, sessionVersion: user.sessionVersion };
  return { org, user, claim, visit: (path: string) => decidePageAccess(path, claim, org.id) };
}

describe("decidePageAccess", () => {
  it("sends missing, unknown, stale and disabled sessions to sign-in", async () => {
    const { org, user, claim, visit } = await signedIn("ADMIN");
    const login = { outcome: "redirect", to: "/login" };
    expect(await decidePageAccess("/admin/users", null, org.id)).toEqual(login);
    expect(await decidePageAccess("/admin/users", { userId: "nobody", sessionVersion: 0 }, org.id)).toEqual(login);
    expect(await decidePageAccess("/admin/users", { ...claim, sessionVersion: claim.sessionVersion + 1 }, org.id)).toEqual(login);
    await db.user.update({ where: { id: user.id }, data: { status: "DISABLED" } });
    expect(await visit("/admin/users")).toEqual(login);
  });

  it("sends unverified users to verification", async () => {
    const { visit } = await signedIn("ADMIN", { emailVerified: false });
    expect(await visit("/admin/users")).toEqual({ outcome: "redirect", to: "/verify-email" });
  });

  it("answers 403 without the permission, whether or not the record exists", async () => {
    const { org, user, visit } = await signedIn("REGISTRAR");
    for (const path of ["/admin/users", "/admin/users/new", "/admin/roles", "/admin/roles/ADMIN", `/admin/users/${user.id}`, "/admin/users/nobody"]) {
      expect([path, await visit(path)]).toEqual([path, { outcome: "forbidden" }]);
    }
    expect(await visit("/admin/dashboard")).toEqual({ outcome: "allow" });
    expect(org.id).toBeTruthy();
  });

  it("keeps participants out of the staff dashboard", async () => {
    const { visit } = await signedIn("PARTICIPANT");
    expect(await visit("/admin/dashboard")).toEqual({ outcome: "redirect", to: "/portal/dashboard" });
    expect(await visit("/portal/dashboard")).toEqual({ outcome: "allow" });
    expect(await visit("/account/security")).toEqual({ outcome: "allow" });
  });

  it("answers 404 for unknown records, malformed ids and other organisations' users alike", async () => {
    const { user, visit } = await signedIn("ADMIN");
    const outsider = await signedIn("ADMIN");
    expect(await visit(`/admin/users/${user.id}`)).toEqual({ outcome: "allow" });
    expect(await visit("/admin/roles/REGISTRAR")).toEqual({ outcome: "allow" });
    for (const path of [`/admin/users/${outsider.user.id}`, "/admin/users/nobody", "/admin/users/%00", "/admin/roles/NOPE"]) {
      expect([path, await visit(path)]).toEqual([path, { outcome: "not_found" }]);
    }
  });

  it("ignores roles held in another organisation", async () => {
    const { claim } = await signedIn("SUPER_ADMIN");
    const other = await createOrganisation();
    expect(await decidePageAccess("/admin/users", claim, other.id)).toEqual({ outcome: "forbidden" });
  });
});
