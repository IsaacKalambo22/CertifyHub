import { createHash, randomBytes } from "node:crypto";

/**
 * One-time tokens for email verification, password reset and invitations.
 *
 * The raw token (256 random bits, base64url) exists only in memory and in the
 * link that is emailed. The database stores SHA-256(raw) alone, so a database
 * leak does not yield usable links. SHA-256 without a salt is appropriate
 * here because the input is high-entropy random data, not a password.
 *
 * Never log a raw token, put it in markup, or pass it to analytics.
 */
export const TOKEN_BYTES = 32;

export type IssuedToken = { token: string; tokenHash: string };

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function issueToken(): IssuedToken {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Cheap shape check before any database lookup (32 bytes → 43 base64url chars). */
export function isWellFormedToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}
