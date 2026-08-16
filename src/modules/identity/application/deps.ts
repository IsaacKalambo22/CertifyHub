import type { Mailer } from "@/infrastructure/email/types";
import type { RateLimitPolicyName, RateLimiter } from "@/lib/rate-limit";
import type { IdentityStore } from "./ports";

/** Everything a use case needs from the outside world. Injected so tests can swap the mailer and clock. */
export type IdentityDeps = {
  store: IdentityStore;
  mailer: Mailer;
  limiter: RateLimiter;
  /** Absolute origin for links in emails, e.g. https://certify.example.org (from APP_URL). */
  appUrl: string;
  now: () => Date;
};

/** Server-derived request facts. Never built from form fields. */
export type RequestContext = {
  organisationId: string;
  /** Client IP from the trusted proxy header; null when unknown (IP limits are then skipped). */
  ip: string | null;
};

/** The signed-in actor as a use case receives it: identity only. Permissions are re-read inside the transaction. */
export type ActorRef = { userId: string; organisationId: string };

export type RateLimited = { status: "rate_limited"; retryAfterSeconds: number };

/**
 * Counts one attempt against every applicable policy (subjects that are null
 * are skipped) and reports the longest wait if any policy is exceeded.
 */
export async function checkRateLimits(
  limiter: RateLimiter,
  checks: ReadonlyArray<readonly [RateLimitPolicyName, string | null]>,
): Promise<RateLimited | null> {
  let retryAfterSeconds = 0;
  for (const [policy, subject] of checks) {
    if (!subject) continue;
    const decision = await limiter.consume(policy, subject);
    if (!decision.allowed) retryAfterSeconds = Math.max(retryAfterSeconds, decision.retryAfterSeconds);
  }
  return retryAfterSeconds > 0 ? { status: "rate_limited", retryAfterSeconds } : null;
}

export const link = (appUrl: string, path: string, token?: string) => {
  const url = new URL(path, appUrl);
  if (token) url.searchParams.set("token", token);
  return url.toString();
};
