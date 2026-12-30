/**
 * Rate limiting contract. Use cases depend on this interface; the PostgreSQL
 * implementation lives in src/infrastructure/rate-limit so every app instance
 * shares the same counters.
 *
 * Callers must respond identically whether or not an account exists: a limit
 * keyed on an email address is applied to unknown addresses too.
 */

export type RateLimitPolicy = { limit: number; windowSeconds: number };

/** Fixed-window policies. Each flow checks every policy that applies to it (IP and account). */
export const RATE_LIMIT_POLICIES = {
  "login:ip": { limit: 30, windowSeconds: 15 * 60 },
  "login:account": { limit: 10, windowSeconds: 15 * 60 },
  "registration:ip": { limit: 5, windowSeconds: 60 * 60 },
  "registration:account": { limit: 3, windowSeconds: 60 * 60 },
  "password_reset:ip": { limit: 10, windowSeconds: 60 * 60 },
  "password_reset:account": { limit: 3, windowSeconds: 60 * 60 },
  "password_reset_confirm:ip": { limit: 10, windowSeconds: 15 * 60 },
  "password_change:account": { limit: 5, windowSeconds: 15 * 60 },
  "verification_resend:ip": { limit: 10, windowSeconds: 60 * 60 },
  "verification_resend:account": { limit: 3, windowSeconds: 60 * 60 },
  "verification_code:ip": { limit: 30, windowSeconds: 15 * 60 },
  // Per day: a code has a million values, so this caps how often an account's codes can be guessed.
  "verification_code:account": { limit: 20, windowSeconds: 24 * 60 * 60 },
  "invitation_create:actor": { limit: 50, windowSeconds: 60 * 60 },
  "invitation_accept:ip": { limit: 10, windowSeconds: 15 * 60 },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitPolicyName = keyof typeof RATE_LIMIT_POLICIES;

export type RateLimitDecision = {
  allowed: boolean;
  /** Attempts left in the current window (0 when blocked). */
  remaining: number;
  /** Seconds until the window resets; 0 when allowed. */
  retryAfterSeconds: number;
};

export interface RateLimiter {
  /** Counts one attempt for `subject` (an IP, normalised email, or user id) and decides. */
  consume(policy: RateLimitPolicyName, subject: string): Promise<RateLimitDecision>;
  /** Clears the counter, e.g. the per-account login counter after a successful sign-in. */
  reset(policy: RateLimitPolicyName, subject: string): Promise<void>;
}

/** Pure decision from the post-increment count. Exported for unit tests. */
export function decide(count: number, policy: RateLimitPolicy, windowEndsAt: Date, now: Date): RateLimitDecision {
  if (count <= policy.limit) {
    return { allowed: true, remaining: policy.limit - count, retryAfterSeconds: 0 };
  }
  const retryAfterSeconds = Math.max(1, Math.ceil((windowEndsAt.getTime() - now.getTime()) / 1000));
  return { allowed: false, remaining: 0, retryAfterSeconds };
}

/** Subjects are compared case- and whitespace-insensitively (emails, IPv6 hex). */
export function normaliseSubject(subject: string): string {
  return subject.trim().toLowerCase();
}
