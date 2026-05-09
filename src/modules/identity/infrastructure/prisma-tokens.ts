import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type {
  EmailVerificationTokenRepository,
  PasswordResetTokenRepository,
  TokenIssue,
} from "../application/ports";

type Tx = Prisma.TransactionClient;

/*
 * Consumption is a single conditional UPDATE (used_at IS NULL AND expires_at > now).
 * PostgreSQL row-locks the token while updating, so of two concurrent consumers
 * exactly one sees count = 1; the other re-evaluates the WHERE clause, finds
 * used_at set, and gets null.
 */

export class PrismaEmailVerificationTokenRepository implements EmailVerificationTokenRepository {
  constructor(private readonly db: Tx) {}

  async issue({ userId, email, tokenHash, expiresAt }: TokenIssue & { email: string }): Promise<void> {
    await this.invalidateActive(userId, new Date());
    await this.db.emailVerificationToken.create({ data: { userId, email, tokenHash, expiresAt } });
  }

  async consume(tokenHash: string, now: Date): Promise<{ userId: string; email: string } | null> {
    const { count } = await this.db.emailVerificationToken.updateMany({
      where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (count !== 1) return null;
    return this.db.emailVerificationToken.findUnique({ where: { tokenHash }, select: { userId: true, email: true } });
  }

  async invalidateActive(userId: string, now: Date): Promise<number> {
    const { count } = await this.db.emailVerificationToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: now },
    });
    return count;
  }
}

export class PrismaPasswordResetTokenRepository implements PasswordResetTokenRepository {
  constructor(private readonly db: Tx) {}

  async issue({ userId, tokenHash, expiresAt }: TokenIssue): Promise<void> {
    await this.invalidateActive(userId, new Date());
    await this.db.passwordResetToken.create({ data: { userId, tokenHash, expiresAt } });
  }

  findUsable(tokenHash: string, now: Date): Promise<{ userId: string } | null> {
    return this.db.passwordResetToken.findFirst({
      where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
      select: { userId: true },
    });
  }

  async consume(tokenHash: string, now: Date): Promise<{ userId: string } | null> {
    const { count } = await this.db.passwordResetToken.updateMany({
      where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (count !== 1) return null;
    return this.db.passwordResetToken.findUnique({ where: { tokenHash }, select: { userId: true } });
  }

  async invalidateActive(userId: string, now: Date): Promise<number> {
    const { count } = await this.db.passwordResetToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: now },
    });
    return count;
  }
}
