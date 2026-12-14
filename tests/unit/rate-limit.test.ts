import { describe, expect, it } from "vitest";
import { RATE_LIMIT_POLICIES, decide, normaliseSubject } from "@/lib/rate-limit";

const policy = { limit: 3, windowSeconds: 60 };
const now = new Date("2026-12-14T10:00:00Z");
const end = new Date("2026-12-14T10:00:45Z");

describe("rate limit decisions", () => {
  it("allows up to the limit and reports what remains", () => {
    expect(decide(1, policy, end, now)).toEqual({ allowed: true, remaining: 2, retryAfterSeconds: 0 });
    expect(decide(3, policy, end, now)).toEqual({ allowed: true, remaining: 0, retryAfterSeconds: 0 });
  });

  it("blocks past the limit until the window ends", () => {
    expect(decide(4, policy, end, now)).toEqual({ allowed: false, remaining: 0, retryAfterSeconds: 45 });
  });

  it("never asks a blocked caller to retry in under a second", () => {
    expect(decide(9, policy, now, now).retryAfterSeconds).toBe(1);
  });

  it("normalises subjects case- and whitespace-insensitively", () => {
    expect(normaliseSubject("  Alice@Example.COM ")).toBe("alice@example.com");
  });

  it("covers every approved flow with sane policies", () => {
    for (const flow of ["login", "registration", "password_reset", "verification_resend", "invitation_accept"]) {
      expect(Object.keys(RATE_LIMIT_POLICIES).some((k) => k.startsWith(`${flow}:`))).toBe(true);
    }
    expect(RATE_LIMIT_POLICIES).toHaveProperty("invitation_create:actor");
    for (const p of Object.values(RATE_LIMIT_POLICIES)) {
      expect(p.limit).toBeGreaterThan(0);
      expect(p.windowSeconds).toBeGreaterThanOrEqual(60);
    }
  });
});
