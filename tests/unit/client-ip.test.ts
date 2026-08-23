import { describe, expect, it } from "vitest";
import { extractClientIp } from "@/lib/http/client-ip";

const h = (init: Record<string, string>) => new Headers(init);

describe("extractClientIp", () => {
  it("trusts no header unless one is configured", () => {
    expect(extractClientIp(h({ "x-real-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9" }), undefined)).toBeNull();
  });

  it("reads the configured header", () => {
    expect(extractClientIp(h({ "x-real-ip": " 203.0.113.9 " }), "x-real-ip")).toBe("203.0.113.9");
    expect(extractClientIp(h({ "x-real-ip": "2001:db8::1" }), "x-real-ip")).toBe("2001:db8::1");
  });

  it("uses the right-most X-Forwarded-For entry (the one our proxy appended)", () => {
    expect(extractClientIp(h({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }), "x-forwarded-for")).toBe("203.0.113.9");
  });

  it("ignores values that are not IP addresses", () => {
    expect(extractClientIp(h({ "x-real-ip": "evil.example" }), "x-real-ip")).toBeNull();
    expect(extractClientIp(h({}), "x-real-ip")).toBeNull();
  });
});
