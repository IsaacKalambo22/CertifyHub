import { describe, expect, it } from "vitest";
import { evaluateSession } from "@/modules/identity/domain/session-policy";

describe("evaluateSession (ADR-003: disabled users lose access immediately)", () => {
  const active = { status: "ACTIVE" as const, sessionVersion: 3 };

  it("accepts an active user whose session version matches", () => {
    expect(evaluateSession(active, 3)).toEqual({ valid: true });
  });

  it("rejects when the user no longer exists", () => {
    expect(evaluateSession(null, 0)).toEqual({ valid: false, reason: "USER_NOT_FOUND" });
  });

  it.each(["DISABLED", "INVITED"] as const)("rejects a %s user even with a matching version", (status) => {
    expect(evaluateSession({ status, sessionVersion: 3 }, 3)).toEqual({ valid: false, reason: "USER_NOT_ACTIVE" });
  });

  it("rejects a session issued before the version was bumped", () => {
    expect(evaluateSession(active, 2)).toEqual({ valid: false, reason: "SESSION_REVOKED" });
  });

  it("rejects a token without a version claim", () => {
    expect(evaluateSession(active, -1).valid).toBe(false);
  });
});
