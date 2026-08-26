import { emailVerificationEmail } from "@/infrastructure/email/templates";
import { hashToken, issueToken, isWellFormedToken } from "@/infrastructure/security/tokens";
import { EMAIL_VERIFICATION_TTL_HOURS, hoursFrom } from "../domain/registration";
import { checkRateLimits, link, type IdentityDeps, type RateLimited, type RequestContext } from "./deps";
import { VERIFY_EMAIL_PATH } from "./register-user";

export type ConfirmEmailResult = { status: "verified" } | { status: "invalid" };

/**
 * Consumes a verification token (single use, atomic) and marks the address
 * verified. Works without a session: the token itself proves control of the
 * mailbox. A token only verifies the address it was issued for.
 */
export async function confirmEmailVerification(
  deps: IdentityDeps,
  token: unknown,
  ctx: RequestContext,
): Promise<ConfirmEmailResult> {
  if (!isWellFormedToken(token)) return { status: "invalid" };
  const now = deps.now();

  return deps.store.transaction(async (r) => {
    const consumed = await r.emailVerificationTokens.consume(hashToken(token), now);
    if (!consumed) return { status: "invalid" } as const;

    const user = await r.users.findById(consumed.userId);
    if (!user || user.email !== consumed.email || user.status === "DISABLED") return { status: "invalid" } as const;
    if (user.emailVerified) return { status: "verified" } as const;

    await r.users.markEmailVerified(user.id, now);
    await r.emailVerificationTokens.invalidateActive(user.id, now);
    await r.audit.record({
      action: "user.email_verified",
      organisationId: ctx.organisationId,
      actorId: user.id,
      entityType: "User",
      entityId: user.id,
      metadata: { via: "verification_link" },
      ip: ctx.ip,
    });
    return { status: "verified" } as const;
  });
}

export type ResendVerificationResult =
  | { status: "sent" }
  | { status: "send_failed" }
  | { status: "already_verified" }
  | RateLimited;

/** Issues a fresh link for the signed-in user; earlier links stop working. */
export async function resendEmailVerification(
  deps: IdentityDeps,
  userId: string,
  ctx: RequestContext,
): Promise<ResendVerificationResult> {
  const user = await deps.store.repositories.users.findById(userId);
  if (!user || user.status !== "ACTIVE") return { status: "send_failed" };
  if (user.emailVerified) return { status: "already_verified" };

  const limited = await checkRateLimits(deps.limiter, [
    ["verification_resend:ip", ctx.ip],
    ["verification_resend:account", user.id],
  ]);
  if (limited) return limited;

  const { token, tokenHash } = issueToken();
  const now = deps.now();
  await deps.store.transaction((r) =>
    r.emailVerificationTokens.issue({
      userId: user.id,
      email: user.email,
      tokenHash,
      expiresAt: hoursFrom(now, EMAIL_VERIFICATION_TTL_HOURS),
    }),
  );

  const sent = await deps.mailer.send(
    emailVerificationEmail({
      to: user.email,
      firstName: user.firstName,
      url: link(deps.appUrl, VERIFY_EMAIL_PATH, token),
      expiresInHours: EMAIL_VERIFICATION_TTL_HOURS,
    }),
  );
  if (sent.ok) return { status: "sent" };

  await deps.store.repositories.audit.record({
    action: "email.delivery_failed",
    organisationId: ctx.organisationId,
    actorId: user.id,
    entityType: "User",
    entityId: user.id,
    metadata: { template: "email_verification" },
    ip: ctx.ip,
  });
  return { status: "send_failed" };
}
