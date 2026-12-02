import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { EmailInUseError } from "../application/errors";
import type { NewUser, UserRecord, UserRepository, UserStatus } from "../application/ports";

type Tx = Prisma.TransactionClient;

const userSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  name: true,
  emailVerified: true,
  status: true,
  passwordHash: true,
  sessionVersion: true,
} as const satisfies Prisma.UserSelect;

export const displayName = (firstName: string, lastName: string) => `${firstName} ${lastName}`.trim();

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly db: Tx) {}

  findById(id: string): Promise<UserRecord | null> {
    return this.db.user.findUnique({ where: { id }, select: userSelect });
  }

  findByEmail(email: string): Promise<UserRecord | null> {
    return this.db.user.findUnique({ where: { email: email.trim().toLowerCase() }, select: userSelect });
  }

  async create(input: NewUser): Promise<UserRecord> {
    try {
      return await this.createRow(input);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new EmailInUseError();
      throw error;
    }
  }

  private createRow(input: NewUser): Promise<UserRecord> {
    return this.db.user.create({
      data: {
        email: input.email.trim().toLowerCase(),
        firstName: input.firstName,
        lastName: input.lastName,
        name: displayName(input.firstName, input.lastName),
        status: input.status,
        passwordHash: input.passwordHash ?? null,
        emailVerified: input.emailVerified ?? null,
      },
      select: userSelect,
    });
  }

  async updateName(id: string, { firstName, lastName }: { firstName: string; lastName: string }): Promise<void> {
    await this.db.user.update({ where: { id }, data: { firstName, lastName, name: displayName(firstName, lastName) } });
  }

  async setStatus(id: string, status: UserStatus): Promise<void> {
    await this.db.user.update({ where: { id }, data: { status, sessionVersion: { increment: 1 } } });
  }

  async setPassword(id: string, passwordHash: string): Promise<void> {
    await this.db.user.update({ where: { id }, data: { passwordHash, sessionVersion: { increment: 1 } } });
  }

  async markEmailVerified(id: string, at: Date): Promise<void> {
    await this.db.user.update({ where: { id }, data: { emailVerified: at } });
  }

  async recordLogin(id: string, at: Date): Promise<void> {
    await this.db.user.update({ where: { id }, data: { lastLoginAt: at } });
  }

  async incrementSessionVersion(id: string): Promise<void> {
    await this.db.user.update({ where: { id }, data: { sessionVersion: { increment: 1 } } });
  }

  async lockForUpdate(ids: readonly string[]): Promise<void> {
    const sorted = [...new Set(ids)].sort();
    if (sorted.length === 0) return;
    await this.db.$queryRaw`SELECT id FROM "user" WHERE id IN (${Prisma.join(sorted)}) ORDER BY id FOR UPDATE`;
  }
}
