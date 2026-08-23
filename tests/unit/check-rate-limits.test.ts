import { describe, expect, it } from "vitest";
import type { RateLimiter, RateLimitPolicyName } from "@/lib/rate-limit";
import { checkRateLimits, link } from "@/modules/identity/application/deps";

function fakeLimiter(blocked: Partial<Record<RateLimitPolicyName, number>>) {
  const calls: string[] = [];
  const limiter: RateLimiter = {
    async consume(policy, subject) {
      calls.push(`${policy}:${subject}`);
      const wait = blocked[policy];
      return wait ? { allowed: false, remaining: 0, retryAfterSeconds: wait } : { allowed: true, remaining: 1, retryAfterSeconds: 0 };
    },
    async reset() {},
  };
  return { limiter, calls };
}

describe("checkRateLimits", () => {
  it("counts every applicable policy and skips unknown subjects", async () => {
    const { limiter, calls } = fakeLimiter({});
    expect(await checkRateLimits(limiter, [["login:ip", null], ["login:account", "a@x.test"]])).toBeNull();
    expect(calls).toEqual(["login:account:a@x.test"]);
  });

  it("reports the longest wait when any policy is exceeded", async () => {
    const { limiter, calls } = fakeLimiter({ "login:ip": 30, "login:account": 600 });
    expect(await checkRateLimits(limiter, [["login:ip", "203.0.113.1"], ["login:account", "a@x.test"]])).toEqual({
      status: "rate_limited",
      retryAfterSeconds: 600,
    });
    expect(calls).toHaveLength(2);
  });
});

describe("link", () => {
  it("builds absolute links with an encoded token", () => {
    expect(link("https://certify.example.org", "/verify-email/confirm", "abc_-1")).toBe(
      "https://certify.example.org/verify-email/confirm?token=abc_-1",
    );
    expect(link("http://localhost:3000", "/login")).toBe("http://localhost:3000/login");
  });
});
