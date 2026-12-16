import { describe, expect, it } from "vitest";
import { describeActivity } from "@/components/admin/activity-text";
import { axisStep } from "@/components/admin/daily-columns";

const ann = { id: "a", name: "Ann Admin", email: "ann@x.test" };
const bob = { kind: "user" as const, id: "b", name: "Bob User", email: "bob@x.test" };
const text = (action: string, metadata: Record<string, unknown> = {}, over: object = {}) =>
  describeActivity({ action, metadata, actor: ann, subject: bob, entityType: "User", entityId: "b", ...over }, (key) => ({ REGISTRAR: "Registrar" })[key] ?? key);

describe("describeActivity", () => {
  it("says who did what to whom", () => {
    expect(text("user.role_assigned", { roleKey: "REGISTRAR" })).toBe("Ann Admin gave Bob User the Registrar role");
    expect(text("user.role_assigned", { roleKey: "REGISTRAR" }, { actor: bob })).toBe("Bob User received the Registrar role");
    expect(text("user.status_changed", { from: "ACTIVE", to: "DISABLED" })).toBe("Ann Admin disabled the account of Bob User");
    expect(text("invitation.created")).toBe("Ann Admin invited Bob User");
  });

  it("identifies participants by number only", () => {
    const subject = { kind: "participant" as const, id: "p", participantNumber: "P-000007" };
    expect(text("participant.created", { participantNumber: "P-000007" }, { subject })).toBe("Ann Admin added participant P-000007");
    expect(text("participant.status_changed", { from: "ACTIVE", to: "ARCHIVED" }, { subject })).toBe("Ann Admin archived participant P-000007");
  });

  it("copes with removed people and unknown actions", () => {
    expect(text("user.registered", {}, { subject: null })).toBe("A removed user created an account");
    expect(text("something.new")).toBe("Something.new");
  });
});

it("picks whole-number axis steps of 1, 2 or 5 × 10ⁿ", () => {
  expect([1, 4, 5, 9, 20, 21, 400, 401].map(axisStep)).toEqual([1, 1, 2, 5, 5, 10, 100, 200]);
});
