import { describe, expect, it } from "vitest";
import { AUDIT_METADATA_SCHEMAS, AuditMetadataError, parseAuditChange, parseAuditMetadata } from "@/modules/audit/domain/events";

describe("audit metadata allowlist", () => {
  it("accepts metadata matching the event's schema", () => {
    expect(parseAuditMetadata("user.role_assigned", { roleKey: "REGISTRAR" })).toEqual({ roleKey: "REGISTRAR" });
    expect(parseAuditMetadata("user.status_changed", { from: "ACTIVE", to: "DISABLED" })).toEqual({
      from: "ACTIVE",
      to: "DISABLED",
    });
    expect(parseAuditMetadata("user.password_changed", {})).toEqual({});
  });

  it("rejects keys that are not on the allowlist, including secrets", () => {
    for (const secret of ["password", "token", "tokenHash", "passwordHash", "secret", "smtpUrl"]) {
      expect(() => parseAuditMetadata("user.password_changed", { [secret]: "x" })).toThrow(AuditMetadataError);
      expect(() => parseAuditMetadata("user.role_assigned", { roleKey: "ADMIN", [secret]: "x" })).toThrow(
        AuditMetadataError,
      );
    }
  });

  it("does not echo rejected values in the error", () => {
    const secret = "s3cr3t-value-that-must-not-leak";
    try {
      parseAuditMetadata("invitation.accepted", { invitationId: "inv1", token: secret });
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).not.toContain(secret);
      expect((error as Error).message).toContain("token"); // the key name is fine
    }
  });

  it("rejects unknown actions and wrongly typed values", () => {
    expect(() => parseAuditMetadata("user.deleted_everything", {})).toThrow(AuditMetadataError);
    expect(() => parseAuditMetadata("toString", {})).toThrow(AuditMetadataError);
    expect(() => parseAuditMetadata("user.status_changed", { from: "ACTIVE", to: "GONE" })).toThrow();
    expect(() => parseAuditMetadata("user.role_assigned", { roleKey: "<script>" })).toThrow();
  });

  it("keeps personal values out of metadata, and before/after to declared fields", () => {
    expect(() => parseAuditMetadata("participant.updated", { fields: ["address"], address: "1 Main St" })).toThrow(AuditMetadataError);
    expect(() => parseAuditMetadata("participant.duplicate_overridden", { matches: [], reason: "twin" })).toThrow(AuditMetadataError);
    expect(parseAuditChange("participant.updated", "before", { address: null })).toEqual({ address: null });
    expect(() => parseAuditChange("participant.updated", "after", { passport: "X1" })).toThrow(AuditMetadataError);
    expect(() => parseAuditChange("participant.updated", "after", undefined)).toThrow(AuditMetadataError);
    expect(() => parseAuditChange("user.signed_in", "after", { email: "a@b.test" })).toThrow(AuditMetadataError);
    expect(parseAuditChange("user.signed_in", "after", undefined)).toBeNull();
  });

  it("defines no metadata field that could carry a credential", () => {
    const forbidden = /pass|token|hash|secret|key$/i;
    for (const [action, schema] of Object.entries(AUDIT_METADATA_SCHEMAS)) {
      for (const field of Object.keys(schema.shape)) {
        if (field === "roleKey") continue; // a role identifier, e.g. "ADMIN"
        expect(field, `${action}.${field}`).not.toMatch(forbidden);
      }
    }
  });
});
