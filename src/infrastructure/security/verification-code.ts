import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";

/**
 * Six-digit codes sent by email. A code has only a million values, so a plain
 * hash of it could be reversed instantly from a leaked database: the stored
 * value is an HMAC keyed with AUTH_SECRET, and salted per issue. Guessing
 * online is stopped by the attempt limits in the email verification use case.
 *
 * Never log a code.
 */
export const VERIFICATION_CODE_LENGTH = 6;

export const generateVerificationCode = (): string =>
  randomInt(0, 10 ** VERIFICATION_CODE_LENGTH)
    .toString()
    .padStart(VERIFICATION_CODE_LENGTH, "0");

export const hashVerificationCode = (code: string, salt: string): string =>
  createHmac("sha256", env.AUTH_SECRET).update(`email-verification-code:${salt}:${code}`, "utf8").digest("hex");

export function verificationCodeMatches(code: string, salt: string, storedHash: string): boolean {
  const actual = Buffer.from(hashVerificationCode(code, salt), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
