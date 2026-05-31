import { describe, expect, it } from "vitest";
import {
  acceptInvitationSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  invitationSchema,
  profileSchema,
  registrationSchema,
} from "@/modules/identity";

const valid = {
  firstName: "  Ada ",
  lastName: "Lovelace",
  email: "  Ada@Example.COM ",
  password: "long enough password",
  confirmPassword: "long enough password",
};

describe("registrationSchema", () => {
  it("normalises names and email", () => {
    expect(registrationSchema.parse(valid)).toMatchObject({ firstName: "Ada", lastName: "Lovelace", email: "ada@example.com" });
  });

  it("drops fields it does not know (role and organisation can't be submitted)", () => {
    const parsed = registrationSchema.parse({ ...valid, role: "SUPER_ADMIN", organisationId: "x" });
    expect(parsed).not.toHaveProperty("role");
    expect(parsed).not.toHaveProperty("organisationId");
  });

  it.each([
    ["empty first name", { firstName: "   " }, "firstName"],
    ["overlong last name", { lastName: "x".repeat(101) }, "lastName"],
    ["control characters", { firstName: "Ada\u0000" }, "firstName"],
    ["bidi override", { lastName: "Love‮lace" }, "lastName"],
    ["bad email", { email: "not-an-email" }, "email"],
    ["short password", { password: "short", confirmPassword: "short" }, "password"],
    ["mismatched confirmation", { confirmPassword: "something else" }, "confirmPassword"],
  ])("rejects %s", (_label, patch, field) => {
    const result = registrationSchema.safeParse({ ...valid, ...patch });
    expect(result.success).toBe(false);
    expect(result.error?.flatten().fieldErrors).toHaveProperty(field);
  });
});

describe("acceptInvitationSchema", () => {
  it("requires a valid, confirmed password", () => {
    expect(acceptInvitationSchema.safeParse({ password: "long enough password", confirmPassword: "long enough password" }).success).toBe(true);
    expect(acceptInvitationSchema.safeParse({ password: "long enough password", confirmPassword: "nope" }).success).toBe(false);
  });
});

describe("invitationSchema", () => {
  it("de-duplicates role keys and requires at least one", () => {
    expect(invitationSchema.parse({ ...valid, roleKeys: ["ADMIN", "ADMIN", "REGISTRAR"] }).roleKeys).toEqual(["ADMIN", "REGISTRAR"]);
    expect(invitationSchema.safeParse({ ...valid, roleKeys: [] }).success).toBe(false);
    expect(invitationSchema.safeParse({ ...valid, roleKeys: ["admin; drop"] }).success).toBe(false);
  });
});

describe("changePasswordSchema", () => {
  it("requires the current password and a confirmed new one", () => {
    const ok = { currentPassword: "old one", password: "long enough password", confirmPassword: "long enough password" };
    expect(changePasswordSchema.safeParse(ok).success).toBe(true);
    expect(changePasswordSchema.safeParse({ ...ok, currentPassword: "" }).error?.flatten().fieldErrors).toHaveProperty("currentPassword");
    expect(changePasswordSchema.safeParse({ ...ok, confirmPassword: "x" }).error?.flatten().fieldErrors).toHaveProperty("confirmPassword");
  });
});

describe("profileSchema and forgotPasswordSchema", () => {
  it("accepts only names on the profile and a normalised email for resets", () => {
    expect(profileSchema.parse({ firstName: " Ada ", lastName: "L", email: "x@y.z" })).toEqual({ firstName: "Ada", lastName: "L" });
    expect(forgotPasswordSchema.parse({ email: " A@B.CO " })).toEqual({ email: "a@b.co" });
    expect(forgotPasswordSchema.safeParse({ email: "nope" }).success).toBe(false);
  });
});
