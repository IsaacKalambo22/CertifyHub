import type { EmailMessage } from "@/infrastructure/email/types";
import { passwordChangedNoticeEmail, passwordResetEmail } from "@/infrastructure/email/templates";
import { hashPassword, verifyPassword } from "@/infrastructure/security/password";
import { hashToken, issueToken, isWellFormedToken } from "@/infrastructure/security/tokens";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  minutesFrom,
  PASSWORD_RESET_TTL_MINUTES,
  resetPasswordSchema,
} from "../domain/registration";
import { checkRateLimits, link, type ActorRef, type IdentityDeps, type RateLimited, type RequestContext } from "./deps";
import { parseNewPassword } from "./new-password";

export const RESET_PASSWORD_PATH = "/reset-password/open";

type FieldErrors = Record<string, string[] | undefined>;

/**
 * Work to run after the response is sent (Next.js `after()`), so response
 * timing doesn't depend on whether an email goes out. Returns whether the
 * email was accepted by the mail server; failures are audited.
 */
export type Delivery = () => Promise<boolean>;

function delivery(
  deps: IdentityDeps,
  message: EmailMessage,
  audit: { organisationId: string; userId: string; ip: string | null },
): Delivery {
  return async () => {
    const sent = await deps.mailer.send(message);
    if (!sent.ok) {
      await deps.store.repositories.audit.record({
        action: "email.delivery_failed",
        organisationId: audit.organisationId,
        actorId: audit.userId,
        entityType: "User",
        entityId: audit.userId,
        metadata: { template: message.template },
        ip: audit.ip,
      });
    }
    return sent.ok;
  };
}

const changedNotice = (deps: IdentityDeps, user: { email: string; firstName: string }) =>
  passwordChangedNoticeEmail({ to: user.email, firstName: user.firstName, resetUrl: link(deps.appUrl, "/forgot-password") });

// --- Request a reset ----------------------------------------------------------

export type RequestResetResult =
  | { status: "invalid"; fieldErrors: FieldErrors }
  | RateLimited
  /** Identical whether or not the account exists; `deliver` is only present when an email is due. */
  | { status: "accepted"; deliver?: Delivery };

/**
 * Starts a password reset for an ACTIVE account. Unknown, invited and
 * disabled addresses get the same answer and nothing is sent. A new request
 * invalidates earlier links.
 */
export async function requestPasswordReset(deps: IdentityDeps, raw: unknown, ctx: RequestContext): Promise<RequestResetResult> {
  const parsed = forgotPasswordSchema.safeParse(raw);
  if (!parsed.success) return { status: "invalid", fieldErrors: parsed.error.flatten().fieldErrors };
  const { email } = parsed.data;

  const limited = await checkRateLimits(deps.limiter, [
    ["password_reset:ip", ctx.ip],
    ["password_reset:account", email],
  ]);
  if (limited) return limited;

  const user = await deps.store.repositories.users.findByEmail(email);
  if (!user || user.status !== "ACTIVE") return { status: "accepted" };

  const { token, tokenHash } = issueToken();
  const now = deps.now();
  await deps.store.transaction(async (r) => {
    await r.passwordResetTokens.issue({ userId: user.id, tokenHash, expiresAt: minutesFrom(now, PASSWORD_RESET_TTL_MINUTES) });
    await r.audit.record({
      action: "user.password_reset_requested",
      organisationId: ctx.organisationId,
      actorId: null,
      entityType: "User",
      entityId: user.id,
      metadata: {},
      ip: ctx.ip,
    });
  });

  const message = passwordResetEmail({
    to: user.email,
    firstName: user.firstName,
    url: link(deps.appUrl, RESET_PASSWORD_PATH, token),
    expiresInMinutes: PASSWORD_RESET_TTL_MINUTES,
  });
  return { status: "accepted", deliver: delivery(deps, message, { organisationId: ctx.organisationId, userId: user.id, ip: ctx.ip }) };
}

// --- Complete a reset ---------------------------------------------------------

/** Whether a reset link can still be used (for showing the form). Consumes nothing. */
export async function previewPasswordReset(deps: IdentityDeps, token: unknown): Promise<{ email: string } | null> {
  if (!isWellFormedToken(token)) return null;
  const repos = deps.store.repositories;
  const usable = await repos.passwordResetTokens.findUsable(hashToken(token), deps.now());
  const user = usable && (await repos.users.findById(usable.userId));
  return user && user.status === "ACTIVE" ? { email: user.email } : null;
}

export type ResetPasswordResult =
  | { status: "invalid"; fieldErrors: FieldErrors }
  | RateLimited
  | { status: "invalid_token" }
  | { status: "reset"; deliver: Delivery };

/**
 * Sets a new password from a reset link (single use, atomic) and signs the
 * user out everywhere. The link proves control of the mailbox, so an
 * unverified address becomes verified.
 */
export async function resetPassword(
  deps: IdentityDeps,
  token: unknown,
  raw: unknown,
  ctx: RequestContext,
): Promise<ResetPasswordResult> {
  const parsed = parseNewPassword(resetPasswordSchema, raw);
  if (!parsed.success) return { status: "invalid", fieldErrors: parsed.fieldErrors };

  const limited = await checkRateLimits(deps.limiter, [["password_reset_confirm:ip", ctx.ip]]);
  if (limited) return limited;
  if (!isWellFormedToken(token)) return { status: "invalid_token" };

  const passwordHash = await hashPassword(parsed.data.password);
  const now = deps.now();

  const user = await deps.store.transaction(async (r) => {
    const consumed = await r.passwordResetTokens.consume(hashToken(token), now);
    if (!consumed) return null;
    const user = await r.users.findById(consumed.userId);
    if (!user || user.status !== "ACTIVE") return null;

    await r.users.setPassword(user.id, passwordHash); // increments sessionVersion
    await r.passwordResetTokens.invalidateActive(user.id, now);

    const base = { organisationId: ctx.organisationId, actorId: user.id, entityType: "User", entityId: user.id, ip: ctx.ip } as const;
    if (!user.emailVerified) {
      await r.users.markEmailVerified(user.id, now);
      await r.emailVerificationTokens.invalidateActive(user.id, now);
      await r.audit.record({ ...base, action: "user.email_verified", metadata: { via: "password_reset" } });
    }
    await r.audit.record({ ...base, action: "user.password_reset", metadata: {} });
    await r.audit.record({ ...base, action: "user.sessions_revoked", metadata: { reason: "password_reset" } });
    return user;
  });
  if (!user) return { status: "invalid_token" };

  // The owner proved control of the mailbox: lift any sign-in lockout.
  await deps.limiter.reset("login:account", user.email);
  return {
    status: "reset",
    deliver: delivery(deps, changedNotice(deps, user), { organisationId: ctx.organisationId, userId: user.id, ip: ctx.ip }),
  };
}

// --- Change while signed in ---------------------------------------------------

export type ChangePasswordResult =
  | { status: "invalid"; fieldErrors: FieldErrors }
  | RateLimited
  | { status: "changed"; deliver: Delivery };

/**
 * Requires the current password. Signs out every session, including the
 * current one (approved M2 decision): the caller must sign the user out.
 */
export async function changePassword(
  deps: IdentityDeps,
  actor: ActorRef,
  raw: unknown,
  ctx: Pick<RequestContext, "ip">,
): Promise<ChangePasswordResult> {
  const parsed = parseNewPassword(changePasswordSchema, raw);
  if (!parsed.success) return { status: "invalid", fieldErrors: parsed.fieldErrors };
  const { currentPassword, password } = parsed.data;

  const limited = await checkRateLimits(deps.limiter, [["password_change:account", actor.userId]]);
  if (limited) return limited;

  const user = await deps.store.repositories.users.findById(actor.userId);
  if (!user || user.status !== "ACTIVE" || !user.passwordHash || !(await verifyPassword(user.passwordHash, currentPassword))) {
    return { status: "invalid", fieldErrors: { currentPassword: ["Your current password is incorrect"] } };
  }
  if (await verifyPassword(user.passwordHash, password)) {
    return { status: "invalid", fieldErrors: { password: ["Choose a password different from your current one"] } };
  }

  const passwordHash = await hashPassword(password);
  const now = deps.now();
  await deps.store.transaction(async (r) => {
    await r.users.setPassword(user.id, passwordHash); // increments sessionVersion
    await r.passwordResetTokens.invalidateActive(user.id, now);
    const base = { organisationId: actor.organisationId, actorId: user.id, entityType: "User", entityId: user.id, ip: ctx.ip } as const;
    await r.audit.record({ ...base, action: "user.password_changed", metadata: {} });
    await r.audit.record({ ...base, action: "user.sessions_revoked", metadata: { reason: "password_changed" } });
  });

  return {
    status: "changed",
    deliver: delivery(deps, changedNotice(deps, user), { organisationId: actor.organisationId, userId: user.id, ip: ctx.ip }),
  };
}
