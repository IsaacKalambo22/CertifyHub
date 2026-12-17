import "server-only";
import { burnPasswordCheck, verifyPassword } from "@/infrastructure/security/password";
import { loginSchema } from "../domain/credentials";
import { identityStore } from "../server";
import type { RateLimiter } from "@/lib/rate-limit";
import { checkRateLimits, type RequestContext } from "./deps";
import type { UserRepository } from "./ports";

export type AuthenticatedUser = {
  id: string;
  email: string;
  name: string | null;
  sessionVersion: number;
};

/**
 * Verifies email + password. Returns null for every failure so callers can't
 * distinguish "no such user" from "wrong password". Not rate limited by
 * itself: the sign-in flow calls signInWithPassword below.
 */
export async function authenticateWithPassword(
  raw: unknown,
  users: UserRepository = identityStore.repositories.users,
): Promise<AuthenticatedUser | null> {
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { email, password } = parsed.data;

  const user = await users.findByEmail(email);

  if (!user?.passwordHash) {
    await burnPasswordCheck(password);
    return null;
  }
  if (!(await verifyPassword(user.passwordHash, password))) return null;
  if (user.status !== "ACTIVE") return null;

  await users.recordLogin(user.id, new Date());
  return { id: user.id, email: user.email, name: user.name, sessionVersion: user.sessionVersion };
}

export type SignInResult =
  | { status: "ok"; user: AuthenticatedUser }
  | { status: "invalid" }
  | { status: "rate_limited"; retryAfterSeconds: number };

/**
 * Sign-in with per-IP and per-account limits, checked before the password so
 * guessing is throttled. The account limit is keyed on the submitted email
 * whether or not it exists, so a "too many attempts" answer reveals nothing.
 * A successful sign-in clears that account's counter. Both outcomes are audited;
 * attempts stopped by a limit are not, so they can't fill the audit log.
 */
export async function signInWithPassword(
  raw: unknown,
  ctx: RequestContext,
  limiter: RateLimiter,
  users: UserRepository = identityStore.repositories.users,
): Promise<SignInResult> {
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return { status: "invalid" };

  const limited = await checkRateLimits(limiter, [
    ["login:ip", ctx.ip],
    ["login:account", parsed.data.email],
  ]);
  if (limited) return limited;

  const user = await authenticateWithPassword(parsed.data, users);
  const base = { organisationId: ctx.organisationId, entityType: "User", metadata: {}, ip: ctx.ip } as const;
  const { audit } = identityStore.repositories;
  if (!user) {
    // The same work whether or not the address has an account, so timing doesn't tell.
    const target = await users.findByEmail(parsed.data.email);
    await audit.record({ ...base, action: "user.sign_in_failed", actorId: null, entityId: target?.id ?? null });
    return { status: "invalid" };
  }
  await audit.record({ ...base, action: "user.signed_in", actorId: user.id, entityId: user.id });
  await limiter.reset("login:account", parsed.data.email);
  return { status: "ok", user };
}
