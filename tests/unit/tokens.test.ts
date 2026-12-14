import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashToken, isWellFormedToken, issueToken } from "@/infrastructure/security/tokens";

describe("one-time tokens", () => {
  it("issues a 256-bit base64url token and its SHA-256 hash", () => {
    const { token, tokenHash } = issueToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(tokenHash).not.toContain(token);
  });

  it("never issues the same token twice", () => {
    const tokens = new Set(Array.from({ length: 1000 }, () => issueToken().token));
    expect(tokens.size).toBe(1000);
  });

  it("hashes deterministically", () => {
    expect(hashToken("abc")).toBe(hashToken("abc"));
    expect(hashToken("abc")).not.toBe(hashToken("abd"));
  });

  it("rejects malformed tokens before any lookup", () => {
    expect(isWellFormedToken(issueToken().token)).toBe(true);
    for (const bad of ["", "short", "x".repeat(44), "a".repeat(42) + "=", "a".repeat(42) + "/", null, 42, undefined]) {
      expect(isWellFormedToken(bad)).toBe(false);
    }
  });
});
