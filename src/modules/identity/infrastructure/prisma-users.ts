import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { EmailInUseError } from "../application/errors";
import type { NewUser, UserRecord, UserRepository, UserSearch, UserStatus, UserSummary } from "../application/ports";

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

/** A user belongs to an organisation through a role there or an invitation from it. */
const memberOf = (organisationId: string): Prisma.UserWhereInput => ({
  OR: [{ roles: { some: { organisationId } } }, { invitations: { some: { organisationId } } }],
});

const summarySelect = (organisationId: string) =>
  ({
    id: true,
    email: true,
    firstName: true,
    lastName: true,
    status: true,
    emailVerified: true,
    lastLoginAt: true,
    createdAt: true,
    roles: { where: { organisationId }, select: { role: { select: { key: true } } } },
  }) satisfies Prisma.UserSelect;

type SummaryRow = Prisma.UserGetPayload<{ select: ReturnType<typeof summarySelect> }>;

const toSummary = ({ roles, ...row }: SummaryRow): UserSummary => ({
  ...row,
  roleKeys: roles.map((r) => r.role.key).sort(),
});

export const displayName = (firstName: string, lastName: string) => `${firstName} ${lastName}`.trim();

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly db: Tx) {}

  async search(organisationId: string, s: UserSearch): Promise<{ items: UserSummary[]; total: number }> {
    const query = s.query?.trim();
    const where: Prisma.UserWhereInput = {
      AND: [
        memberOf(organisationId),
        query
          ? {
              OR: [
                { email: { contains: query, mode: "insensitive" } },
                { firstName: { contains: query, mode: "insensitive" } },
                { lastName: { contains: query, mode: "insensitive" } },
                { name: { contains: query, mode: "insensitive" } },
              ],
            }
          : {},
        s.roleKey ? { roles: { some: { organisationId, role: { key: s.roleKey } } } } : {},
        s.status ? { status: s.status } : {},
      ],
    };
    const [rows, total] = await Promise.all([
      this.db.user.findMany({
        where,
        select: summarySelect(organisationId),
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: s.skip,
        take: s.take,
      }),
      this.db.user.count({ where }),
    ]);
    return { items: rows.map(toSummary), total };
  }

  async findMember(organisationId: string, userId: string): Promise<UserSummary | null> {
    const row = await this.db.user.findFirst({
      where: { AND: [{ id: userId }, memberOf(organisationId)] },
      select: summarySelect(organisationId),
    });
    return row ? toSummary(row) : null;
  }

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
