import { describe, expect, it } from "vitest";
import { safeCallbackPath } from "@/lib/auth/safe-redirect";

describe("safeCallbackPath (no open redirects after login)", () => {
  it.each(["/admin/dashboard", "/portal/certificates?tab=1"])("allows same-site path %s", (p) => {
    expect(safeCallbackPath(p)).toBe(p);
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/admin\\..\\evil",
    "javascript:alert(1)",
    "/admin\r\nSet-Cookie: x",
    "",
    null,
    42,
  ])("falls back for %s", (p) => {
    expect(safeCallbackPath(p)).toBe("/dashboard");
  });
});
