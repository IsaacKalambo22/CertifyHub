import type { EmailMessage } from "@/infrastructure/email/types";
import { emailVerificationEmail, existingAccountNoticeEmail } from "@/infrastructure/email/templates";
import { hashToken, issueToken, isWellFormedToken } from "@/infrastructure/security/tokens";
import {
  generateVerificationCode,
  hashVerificationCode,
  verificationCodeMatches,
} from "@/infrastructure/security/verification-code";
import {
  EMAIL_CODE_MAX_ATTEMPTS,
  EMAIL_CODE_TTL_MINUTES,
  minutesFrom,
  PENDING_VERIFICATION_TTL_MINUTES,
  verificationCodeSchema,
} from "../domain/registration";
import { checkRateLimits, link, type IdentityDeps, type RateLimited, type RequestContext } from "./deps";
import type { IdentityRepositories } from "./ports";

/*
 * An address is verified by typing the emailed code into a browser that
 * already belongs to the account: the one that registered it (it holds the
 * pending token in an HttpOnly cookie) or a signed-in session. The email
 * contains nothing to click. So someone who registers another person's
 * address can't have the owner verify the account for them by accident.
 */

/** Who is verifying: a signed-in user, or the browser that just registered. */
export type VerificationSubject = { userId: string } | { pendingToken: string };

/** Stores a new code for the user; earlier codes stop working. Returns what to email and the browser's pending token. */
export async function issueVerificationCode(
  r: IdentityRepositories,
  user: { id: string; email: string },
  now: Date,
): Promise<{ code: string; pendingToken: string }> {
  const code = generateVerificationCode();
  const { token, tokenHash } = issueToken();
  await r.emailVerificationTokens.issue({
    userId: user.id,
    email: user.email,
    tokenHash,
    codeHash: hashVerificationCode(code, tokenHash),
    expiresAt: minutesFrom(now, EMAIL_CODE_TTL_MINUTES),
  });
  return { code, pendingToken: token };
}

type Target = {
  userId: string;
  email: string;
  firstName: string;
  verified: boolean;
  /**
   * The browser "registered" an address that already had an account. No code
   * exists, so none can match, but every answer is the same as for a new one.
   */
  decoy: boolean;
  /** Subject of the per-account limits. A decoy has its own, so it can't use up the real owner's. */
  limitKey: string;
};

async function resolveTarget(deps: IdentityDeps, subject: VerificationSubject): Promise<Target | null> {
  const repos = deps.store.repositories;
  if ("userId" in subject) {
    const user = await repos.users.findById(subject.userId);
    if (!user || user.status !== "ACTIVE") return null;
    return { userId: user.id, email: user.email, firstName: user.firstName, verified: !!user.emailVerified, decoy: false, limitKey: user.id };
  }
  if (!isWellFormedToken(subject.pendingToken)) return null;
  const pending = await repos.emailVerificationTokens.findPending(
    hashToken(subject.pendingToken),
    minutesFrom(deps.now(), -PENDING_VERIFICATION_TTL_MINUTES),
  );
  const user = pending && (await repos.users.findById(pending.userId));
  if (!pending || !user) return null;
  // Verified in the meantime (e.g. the owner reset the password): don't reveal it here.
  const decoy = !pending.hasCode || !!user.emailVerified || user.status !== "ACTIVE" || user.email !== pending.email;
  return {
    userId: user.id,
    email: pending.email,
    firstName: user.firstName,
    verified: false,
    decoy,
    limitKey: decoy ? `pending:${pending.id}` : user.id,
  };
}

/** The address a registering browser is verifying, or null when its cookie is unknown or too old. */
export async function previewPendingVerification(deps: IdentityDeps, pendingToken: string): Promise<{ email: string } | null> {
  const target = await resolveTarget(deps, { pendingToken });
  return target && { email: target.email };
}

export type ConfirmEmailResult =
  | { status: "verified" }
  | { status: "invalid"; message: string }
  /** Wrong, expired, superseded or out of attempts: deliberately not distinguished. */
  | { status: "incorrect" }
  /** The browser's registration is unknown or too old: sign in to continue. */
  | { status: "no_pending" }
  | RateLimited;

/** Checks the emailed code (limited attempts, single use) and marks the address verified. */
export async function confirmEmailCode(
  deps: IdentityDeps,
  subject: VerificationSubject,
  rawCode: unknown,
  ctx: RequestContext,
): Promise<ConfirmEmailResult> {
  const parsed = verificationCodeSchema.safeParse(rawCode);
  if (!parsed.success) return { status: "invalid", message: parsed.error.issues[0].message };
  const code = parsed.data;

  const target = await resolveTarget(deps, subject);
  if (!target) return { status: "no_pending" };
  if (target.verified) return { status: "verified" };

  const limited = await checkRateLimits(deps.limiter, [
    ["verification_code:ip", ctx.ip],
    ["verification_code:account", target.limitKey],
  ]);
  if (limited) return limited;
  if (target.decoy) return { status: "incorrect" };

  const now = deps.now();
  return deps.store.transaction(async (r) => {
    // Counts the attempt and locks the row first, so parallel guesses can't exceed the limit.
    const active = await r.emailVerificationTokens.countAttempt(target.userId, now, EMAIL_CODE_MAX_ATTEMPTS);
    const match = active.find((c) => c.email === target.email && verificationCodeMatches(code, c.tokenHash, c.codeHash));
    if (!match) return { status: "incorrect" } as const;

    await r.users.markEmailVerified(target.userId, now);
    await r.emailVerificationTokens.invalidateActive(target.userId, now);
    await r.audit.record({
      action: "user.email_verified",
      organisationId: ctx.organisationId,
      actorId: target.userId,
      entityType: "User",
      entityId: target.userId,
      metadata: { via: "verification_code" },
      ip: ctx.ip,
    });
    return { status: "verified" } as const;
  });
}

export type ResendVerificationResult =
  | { status: "sent"; email: string }
  | { status: "send_failed" }
  | { status: "already_verified" }
  | { status: "no_pending" }
  | RateLimited;

/** Emails a fresh code; earlier codes stop working. */
export async function resendVerificationCode(
  deps: IdentityDeps,
  subject: VerificationSubject,
  ctx: RequestContext,
): Promise<ResendVerificationResult> {
  const target = await resolveTarget(deps, subject);
  if (!target) return { status: "no_pending" };
  if (target.verified) return { status: "already_verified" };

  const limited = await checkRateLimits(deps.limiter, [
    ["verification_resend:ip", ctx.ip],
    ["verification_resend:account", target.limitKey],
  ]);
  if (limited) return limited;

  let message: EmailMessage;
  if (target.decoy) {
    message = existingAccountNoticeEmail({ to: target.email, firstName: target.firstName, signInUrl: link(deps.appUrl, "/login") });
  } else {
    const { code } = await deps.store.transaction((r) =>
      issueVerificationCode(r, { id: target.userId, email: target.email }, deps.now()),
    );
    message = emailVerificationEmail({ to: target.email, firstName: target.firstName, code, expiresInMinutes: EMAIL_CODE_TTL_MINUTES });
  }

  const sent = await deps.mailer.send(message);
  if (sent.ok) return { status: "sent", email: target.email };

  await deps.store.repositories.audit.record({
    action: "email.delivery_failed",
    organisationId: ctx.organisationId,
    actorId: target.decoy ? null : target.userId,
    entityType: "User",
    entityId: target.userId,
    metadata: { template: message.template },
    ip: ctx.ip,
  });
  return { status: "send_failed" };
}
