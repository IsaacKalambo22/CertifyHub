import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { RoleRecord, RoleRepository, UserStatus } from "../application/ports";

type Tx = Prisma.TransactionClient;

const roleSelect = {
  id: true,
  key: true,
  name: true,
  description: true,
  isSystem: true,
  permissions: { select: { permission: { select: { key: true } } } },
} as const satisfies Prisma.RoleSelect;

type RoleRow = Prisma.RoleGetPayload<{ select: typeof roleSelect }>;

const toRecord = ({ permissions, ...role }: RoleRow): RoleRecord => ({
  ...role,
  permissions: permissions.map((p) => p.permission.key).sort(),
});

export class PrismaRoleRepository implements RoleRepository {
  constructor(private readonly db: Tx) {}

  async list(): Promise<RoleRecord[]> {
    return (await this.db.role.findMany({ select: roleSelect, orderBy: { key: "asc" } })).map(toRecord);
  }

  async findByKey(key: string): Promise<RoleRecord | null> {
    const row = await this.db.role.findUnique({ where: { key }, select: roleSelect });
    return row ? toRecord(row) : null;
  }

  async roleKeysOf(userId: string, organisationId: string): Promise<string[]> {
    const rows = await this.db.userRole.findMany({
      where: { userId, organisationId },
      select: { role: { select: { key: true } } },
    });
    return rows.map((r) => r.role.key).sort();
  }

  async permissionsOf(userId: string, organisationId: string): Promise<Set<string>> {
    const rows = await this.db.rolePermission.findMany({
      where: { role: { users: { some: { userId, organisationId } } } },
      select: { permission: { select: { key: true } } },
    });
    return new Set(rows.map((r) => r.permission.key));
  }

  async assign(userId: string, roleId: string, organisationId: string): Promise<boolean> {
    const { count } = await this.db.userRole.createMany({
      data: [{ userId, roleId, organisationId }],
      skipDuplicates: true,
    });
    return count === 1;
  }

  async revoke(userId: string, roleId: string, organisationId: string): Promise<boolean> {
    const { count } = await this.db.userRole.deleteMany({ where: { userId, roleId, organisationId } });
    return count === 1;
  }

  async lockRole(roleKey: string): Promise<void> {
    await this.db.$queryRaw`SELECT id FROM "role" WHERE key = ${roleKey} FOR UPDATE`;
  }

  async memberCounts(organisationId: string): Promise<Record<string, number>> {
    const rows = await this.db.userRole.groupBy({ by: ["roleId"], where: { organisationId }, _count: { _all: true } });
    const roles = await this.db.role.findMany({ select: { id: true, key: true } });
    const keyOf = new Map(roles.map((r) => [r.id, r.key]));
    return Object.fromEntries(rows.map((r) => [keyOf.get(r.roleId) ?? r.roleId, r._count._all]));
  }

  async members(roleKey: string, organisationId: string) {
    const rows = await this.db.userRole.findMany({
      where: { organisationId, role: { key: roleKey } },
      select: { user: { select: { id: true, email: true, name: true, status: true } } },
      orderBy: { user: { email: "asc" } },
    });
    return rows.map((r) => ({ ...r.user, status: r.user.status as UserStatus }));
  }

  countActiveHolders(roleKey: string, organisationId: string): Promise<number> {
    return this.db.userRole.count({ where: { organisationId, role: { key: roleKey }, user: { status: "ACTIVE" } } });
  }
}
