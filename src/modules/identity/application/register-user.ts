import { emailVerificationEmail, existingAccountNoticeEmail } from "@/infrastructure/email/templates";
import { burnPasswordCheck, hashPassword } from "@/infrastructure/security/password";
import { issueToken } from "@/infrastructure/security/tokens";
import { EMAIL_CODE_TTL_MINUTES, minutesFrom, registrationSchema } from "../domain/registration";
import { checkRateLimits, link, type IdentityDeps, type RateLimited, type RequestContext } from "./deps";
import { issueVerificationCode } from "./email-verification";
import { EmailInUseError } from "./errors";
import { parseNewPassword } from "./new-password";

export const PARTICIPANT_ROLE = "PARTICIPANT";

export type RegisterResult =
  | { status: "invalid"; fieldErrors: Record<string, string[] | undefined> }
  | RateLimited
  /**
   * Identical for a new and an already-registered address, so the response
   * never reveals whether an account exists. `emailSent` is false when the
   * mailer failed for either kind of email. `pendingToken` belongs in an
   * HttpOnly cookie: it lets this browser enter the emailed code.
   */
  | { status: "accepted"; emailSent: boolean; pendingToken: string };

/**
 * Self-registration (WORKFLOWS.md §1): an ACTIVE, unverified user with the
 * PARTICIPANT role in the request's organisation. If the address is already
 * registered, nothing changes and the owner gets a notice email instead.
 */
export async function registerUser(deps: IdentityDeps, raw: unknown, ctx: RequestContext): Promise<RegisterResult> {
  const parsed = parseNewPassword(registrationSchema, raw);
  if (!parsed.success) return { status: "invalid", fieldErrors: parsed.fieldErrors };
  const { firstName, lastName, email, password } = parsed.data;

  const limited = await checkRateLimits(deps.limiter, [
    ["registration:ip", ctx.ip],
    ["registration:account", email],
  ]);
  if (limited) return limited;

  const existing = await deps.store.repositories.users.findByEmail(email);
  if (existing) return notifyExistingAccount(deps, existing, password);

  // Hash before the transaction: Argon2 is slow and must not hold row locks.
  const passwordHash = await hashPassword(password);
  const now = deps.now();

  let created: { id: string; code: string; pendingToken: string };
  try {
    created = await deps.store.transaction(async (r) => {
      const role = await r.roles.findByKey(PARTICIPANT_ROLE);
      if (!role) throw new Error("PARTICIPANT role missing: run the seed");

      const user = await r.users.create({ email, firstName, lastName, status: "ACTIVE", passwordHash, emailVerified: null });
      await r.roles.assign(user.id, role.id, ctx.organisationId);
      const issued = await issueVerificationCode(r, user, now);

      const base = { organisationId: ctx.organisationId, actorId: user.id, entityType: "User", entityId: user.id, ip: ctx.ip } as const;
      await r.audit.record({ ...base, action: "user.registered", metadata: {} });
      await r.audit.record({ ...base, action: "user.role_assigned", metadata: { roleKey: PARTICIPANT_ROLE } });
      return { id: user.id, ...issued };
    });
  } catch (error) {
    // Lost a race with a concurrent registration of the same address.
    if (error instanceof EmailInUseError) {
      const winner = await deps.store.repositories.users.findByEmail(email);
      if (winner) return notifyExistingAccount(deps, winner, null);
    }
    throw error;
  }

  // Committed; now send. A failure is reported, never hidden.
  const sent = await deps.mailer.send(
    emailVerificationEmail({
      to: email,
      firstName,
      code: created.code,
      expiresInMinutes: EMAIL_CODE_TTL_MINUTES,
    }),
  );
  if (!sent.ok) {
    await deps.store.repositories.audit.record({
      action: "email.delivery_failed",
      organisationId: ctx.organisationId,
      actorId: created.id,
      entityType: "User",
      entityId: created.id,
      metadata: { template: "email_verification" },
      ip: ctx.ip,
    });
  }
  return { status: "accepted", emailSent: sent.ok, pendingToken: created.pendingToken };
}

async function notifyExistingAccount(
  deps: IdentityDeps,
  user: { id: string; email: string; firstName: string },
  password: string | null,
): Promise<RegisterResult> {
  // Spend the same Argon2 work as a real registration, so timing doesn't reveal the branch.
  if (password) await burnPasswordCheck(password);
  const { token, tokenHash } = issueToken();
  await deps.store.repositories.emailVerificationTokens.issueDecoy({
    userId: user.id,
    email: user.email,
    tokenHash,
    expiresAt: minutesFrom(deps.now(), EMAIL_CODE_TTL_MINUTES),
  });
  const sent = await deps.mailer.send(
    existingAccountNoticeEmail({ to: user.email, firstName: user.firstName, signInUrl: link(deps.appUrl, "/login") }),
  );
  return { status: "accepted", emailSent: sent.ok, pendingToken: token };
}
