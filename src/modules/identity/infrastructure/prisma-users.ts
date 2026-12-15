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

  async statusCounts(organisationId: string): Promise<Record<UserStatus, number> & { unverified: number }> {
    const [rows, unverified] = await Promise.all([
      this.db.user.groupBy({ by: ["status"], where: memberOf(organisationId), _count: { _all: true } }),
      this.db.user.count({ where: { AND: [memberOf(organisationId), { status: "ACTIVE", emailVerified: null }] } }),
    ]);
    const count = (status: UserStatus) => rows.find((r) => r.status === status)?._count._all ?? 0;
    return { ACTIVE: count("ACTIVE"), INVITED: count("INVITED"), DISABLED: count("DISABLED"), unverified };
  }

  async createdPerDay(organisationId: string, since: Date): Promise<Record<string, number>> {
    // The same membership rule as memberOf(), grouped in the database.
    const rows = await this.db.$queryRaw<Array<{ day: string; count: number }>>`
      SELECT to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
      FROM "user" u
      WHERE u.created_at >= ${since}
        AND (EXISTS (SELECT 1 FROM user_role r WHERE r.user_id = u.id AND r.organisation_id = ${organisationId})
          OR EXISTS (SELECT 1 FROM invitation i WHERE i.user_id = u.id AND i.organisation_id = ${organisationId}))
      GROUP BY 1`;
    return Object.fromEntries(rows.map((r) => [r.day, r.count]));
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
