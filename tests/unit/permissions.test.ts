import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, hasPermissions, isPermission, PERMISSIONS, PRIVILEGED_ROLE_KEYS, ROLES, ROLE_KEYS } from "@/lib/permissions";

describe("permission catalogue", () => {
  it("uses resource.action keys", () => {
    for (const key of ALL_PERMISSIONS) expect(key).toMatch(/^[a-z]+\.[a-z]+(_[a-z]+)*$/);
  });

  it("only assigns permissions that exist in the catalogue", () => {
    for (const key of ROLE_KEYS) {
      for (const p of ROLES[key].permissions) expect(isPermission(p), `${key} → ${p}`).toBe(true);
    }
  });

  it("gives participants no administrative permissions", () => {
    expect(ROLES.PARTICIPANT.permissions).toHaveLength(0);
  });

  it("keeps results confirmation separate from certificate issuance", () => {
    expect(ROLES.RESULTS_OFFICER.permissions).not.toContain("results.approve");
    expect(ROLES.RESULTS_OFFICER.permissions).not.toContain("certificates.issue");
    expect(ROLES.CERTIFICATION_OFFICER.permissions).not.toContain("results.update");
    expect(ROLES.CERTIFICATION_OFFICER.permissions).not.toContain("results.approve");
  });

  it("does not let registrars or programme managers touch results or certificates", () => {
    for (const role of [ROLES.REGISTRAR, ROLES.PROGRAMME_MANAGER]) {
      expect(role.permissions.some((p) => p.startsWith("certificates."))).toBe(false);
      expect(role.permissions).not.toContain("results.update");
    }
  });

  it("grants super admins every permission", () => {
    expect(new Set(ROLES.SUPER_ADMIN.permissions)).toEqual(new Set(Object.keys(PERMISSIONS)));
  });

  it("has 26 permissions, including users.assign_privileged (M2)", () => {
    expect(ALL_PERMISSIONS).toHaveLength(26);
    expect(isPermission("users.assign_privileged")).toBe(true);
  });

  it("gives users.assign_privileged to SUPER_ADMIN only", () => {
    const holders = ROLE_KEYS.filter((k) => ROLES[k].permissions.includes("users.assign_privileged"));
    expect(holders).toEqual(["SUPER_ADMIN"]);
  });

  it("gives ADMIN everything except users.assign_privileged", () => {
    expect(new Set(ROLES.ADMIN.permissions)).toEqual(
      new Set(ALL_PERMISSIONS.filter((p) => p !== "users.assign_privileged")),
    );
  });

  it("marks ADMIN and SUPER_ADMIN as privileged roles", () => {
    expect([...PRIVILEGED_ROLE_KEYS].sort()).toEqual(["ADMIN", "SUPER_ADMIN"]);
  });

  it("rejects unknown keys", () => {
    expect(isPermission("certificates.delete")).toBe(false);
    expect(isPermission("__proto__")).toBe(false);
  });
});

describe("hasPermissions", () => {
  const granted = new Set(["participants.read", "participants.create"]);
  it("requires every listed permission", () => {
    expect(hasPermissions(granted, "participants.read")).toBe(true);
    expect(hasPermissions(granted, "participants.read", "participants.import")).toBe(false);
  });
});
