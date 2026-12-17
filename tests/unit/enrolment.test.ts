import { describe, expect, it } from "vitest";
import { describeActivity } from "@/components/admin/activity-text";
import { AuditMetadataError, parseAuditChange, parseAuditMetadata } from "@/modules/audit/domain/events";
import {
  acceptsEnrolments,
  actionsFor,
  ENROLMENT_ACTIONS,
  formatEnrolmentNumber,
  initialStaffStatus,
  isActiveEnrolment,
  isFinalEnrolment,
  reasonSchema,
  targetStatus,
} from "@/modules/enrolments/domain/enrolment";

describe("enrolment lifecycle", () => {
  it("offers each status only its own next steps", () => {
    expect(actionsFor("REGISTERED")).toEqual(["confirm", "withdraw", "cancel"]);
    expect(actionsFor("ENROLLED")).toEqual(["start", "withdraw", "cancel"]);
    expect(actionsFor("IN_PROGRESS")).toEqual(["complete", "withdraw", "cancel"]);
    for (const final of ["COMPLETED", "WITHDRAWN", "CANCELLED"] as const) {
      expect(actionsFor(final)).toEqual([]);
      expect(isFinalEnrolment(final)).toBe(true);
    }
  });

  it("asks for a reason exactly when leaving", () => {
    expect(Object.entries(ENROLMENT_ACTIONS).filter(([, a]) => a.reason).map(([k]) => k)).toEqual(["withdraw", "cancel"]);
  });

  it("joins a programme where it is", () => {
    expect(initialStaffStatus("PUBLISHED")).toBe("ENROLLED");
    expect(initialStaffStatus("IN_PROGRESS")).toBe("IN_PROGRESS");
    expect(targetStatus("confirm", "PUBLISHED")).toBe("ENROLLED");
    expect(targetStatus("confirm", "IN_PROGRESS")).toBe("IN_PROGRESS");
    expect(targetStatus("withdraw", "IN_PROGRESS")).toBe("WITHDRAWN");
  });

  it("takes enrolments only while published or in progress", () => {
    expect((["DRAFT", "PUBLISHED", "IN_PROGRESS", "COMPLETED", "ARCHIVED"] as const).filter(acceptsEnrolments)).toEqual(["PUBLISHED", "IN_PROGRESS"]);
  });

  it("counts every status but withdrawn and cancelled as holding a place", () => {
    expect((["REGISTERED", "ENROLLED", "IN_PROGRESS", "COMPLETED", "WITHDRAWN", "CANCELLED"] as const).filter(isActiveEnrolment)).toEqual([
      "REGISTERED",
      "ENROLLED",
      "IN_PROGRESS",
      "COMPLETED",
    ]);
  });

  it("formats numbers and checks reasons", () => {
    expect(formatEnrolmentNumber(7)).toBe("E-000007");
    expect(formatEnrolmentNumber(1234567)).toBe("E-1234567");
    expect(reasonSchema.safeParse("  Moved away ").data).toBe("Moved away");
    for (const bad of ["", "  ", "ok", "x".repeat(501), "bad\u0000"]) expect(reasonSchema.safeParse(bad).success).toBe(false);
  });
});

describe("enrolment activity and audit", () => {
  const ann = { id: "a", name: "Ann Admin", email: "ann@x.test" };
  const subject = { kind: "enrolment" as const, id: "e", enrolmentNumber: "E-000007" };
  const text = (action: string, metadata: Record<string, unknown>) =>
    describeActivity({ action, metadata, actor: ann, subject, entityType: "Enrolment", entityId: "e" }, (k) => k);

  it("names enrolments by number only", () => {
    expect(text("enrolment.created", {})).toBe("Ann Admin created enrolment E-000007");
    expect(text("enrolment.status_changed", { from: "ENROLLED", to: "WITHDRAWN" })).toBe("Ann Admin recorded the withdrawal of enrolment E-000007");
    expect(text("enrolment.status_changed", { from: "REGISTERED", to: "ENROLLED" })).toBe("Ann Admin confirmed enrolment E-000007");
  });

  it("keeps the reason out of metadata, and makes it optional in `after`", () => {
    expect(() => parseAuditMetadata("enrolment.status_changed", { from: "ENROLLED", to: "WITHDRAWN", reason: "ill" })).toThrow(AuditMetadataError);
    expect(parseAuditChange("enrolment.status_changed", "after", { reason: "ill" })).toEqual({ reason: "ill" });
    expect(parseAuditChange("enrolment.status_changed", "after", undefined)).toBeNull();
    expect(() => parseAuditChange("enrolment.status_changed", "after", { reason: "ill", name: "Ann" })).toThrow(AuditMetadataError);
    expect(() => parseAuditMetadata("enrolment.created", { enrolmentNumber: "E-1", participantId: "p", programmeId: "q", source: "ADMIN", status: "ENROLLED" })).toThrow(
      AuditMetadataError,
    );
    expect(parseAuditMetadata("programme.status_changed", { from: "PUBLISHED", to: "IN_PROGRESS", enrolmentsStarted: 3 })).toMatchObject({ enrolmentsStarted: 3 });
  });
});
