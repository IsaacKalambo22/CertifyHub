import { describe, expect, it } from "vitest";
import { canChangeStatus, evaluateRoleChange, type RoleChangeRequest } from "@/modules/identity";
import { ROLES, type RoleKey } from "@/lib/permissions";

const actorWith = (roleKeys: RoleKey[]) => ({
  actorUserId: "actor",
  actorRoleKeys: roleKeys,
  actorPermissions: new Set(roleKeys.flatMap((k) => ROLES[k].permissions)),
});
const role = (key: RoleKey) => ({ key, permissions: ROLES[key].permissions });
const change = (actor: RoleKey[], target: RoleKey, targetUserId = "target"): RoleChangeRequest => ({
  ...actorWith(actor),
  targetUserId,
  role: role(target),
});

describe("role grant policy", () => {
  it("lets SUPER_ADMIN grant every role, including SUPER_ADMIN", () => {
    for (const key of Object.keys(ROLES) as RoleKey[]) {
      expect(evaluateRoleChange(change(["SUPER_ADMIN"], key))).toEqual({ allowed: true });
    }
  });

  it("lets ADMIN grant non-privileged roles only", () => {
    expect(evaluateRoleChange(change(["ADMIN"], "REGISTRAR"))).toEqual({ allowed: true });
    expect(evaluateRoleChange(change(["ADMIN"], "PARTICIPANT"))).toEqual({ allowed: true });
    expect(evaluateRoleChange(change(["ADMIN"], "ADMIN"))).toEqual({
      allowed: false,
      reason: "PRIVILEGED_ROLE_REQUIRES_PERMISSION",
    });
    expect(evaluateRoleChange(change(["ADMIN"], "SUPER_ADMIN"))).toEqual({
      allowed: false,
      reason: "PRIVILEGED_ROLE_REQUIRES_PERMISSION",
    });
  });

  it("requires the SUPER_ADMIN role itself to grant SUPER_ADMIN", () => {
    const req = change(["ADMIN"], "SUPER_ADMIN");
    const withPrivilege = { ...req, actorPermissions: new Set([...req.actorPermissions, "users.assign_privileged"]) };
    expect(evaluateRoleChange(withPrivilege)).toEqual({ allowed: false, reason: "SUPER_ADMIN_ONLY" });
  });

  it("refuses roles carrying permissions the actor lacks", () => {
    const req: RoleChangeRequest = {
      actorUserId: "actor",
      actorRoleKeys: ["CUSTOM"],
      actorPermissions: new Set(["users.manage", "participants.read"]),
      targetUserId: "target",
      role: role("REGISTRAR"),
    };
    expect(evaluateRoleChange(req)).toEqual({ allowed: false, reason: "ROLE_EXCEEDS_ACTOR_PERMISSIONS" });
  });

  it("refuses actors without users.manage", () => {
    expect(evaluateRoleChange(change(["CERTIFICATION_OFFICER"], "PARTICIPANT"))).toEqual({
      allowed: false,
      reason: "MISSING_USERS_MANAGE",
    });
  });

  it("never lets an actor change their own roles or status", () => {
    expect(evaluateRoleChange(change(["SUPER_ADMIN"], "PARTICIPANT", "actor"))).toEqual({
      allowed: false,
      reason: "SELF_ROLE_CHANGE",
    });
    expect(canChangeStatus("actor", "actor")).toBe(false);
    expect(canChangeStatus("actor", "target")).toBe(true);
  });
});
