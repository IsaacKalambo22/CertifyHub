import { describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { ALL_PERMISSIONS, ROLES, ROLE_KEYS } from "@/lib/permissions";
import { SEED_ADMIN_EMAIL, SEED_ORG_SLUG } from "./support/constants";
import { seedTestDatabase } from "./support/prisma-cli";

async function snapshot() {
  const roles = await db.role.findMany({
    orderBy: { key: "asc" },
    select: { key: true, isSystem: true, permissions: { select: { permission: { select: { key: true } } } } },
  });
  return {
    organisations: await db.organisation.count({ where: { slug: SEED_ORG_SLUG } }),
    permissions: (await db.permission.findMany({ select: { key: true } })).map((p) => p.key).sort(),
    roles: roles.map((r) => ({
      key: r.key,
      isSystem: r.isSystem,
      permissions: r.permissions.map((p) => p.permission.key).sort(),
    })),
    superAdmins: await db.userRole.count({ where: { role: { key: "SUPER_ADMIN" }, user: { email: SEED_ADMIN_EMAIL } } }),
  };
}

describe("seed (prisma/seed.ts against the test database)", () => {
  it("creates the organisation", async () => {
    const org = await db.organisation.findUnique({ where: { slug: SEED_ORG_SLUG } });
    expect(org?.status).toBe("ACTIVE");
  });

  it("creates exactly the 25 catalogue permissions", async () => {
    const { permissions } = await snapshot();
    expect(permissions).toHaveLength(25);
    expect(permissions).toEqual([...ALL_PERMISSIONS].sort());
  });

  it("creates the 7 system roles with exactly their catalogue permission bundles", async () => {
    const { roles } = await snapshot();
    expect(roles.map((r) => r.key)).toEqual([...ROLE_KEYS].sort());
    for (const role of roles) {
      expect(role.isSystem, role.key).toBe(true);
      expect(role.permissions, role.key).toEqual([...ROLES[role.key as keyof typeof ROLES].permissions].sort());
    }
  });

  it("grants the seeded administrator SUPER_ADMIN in the seeded organisation, with a hashed password", async () => {
    const admin = await db.user.findUniqueOrThrow({
      where: { email: SEED_ADMIN_EMAIL },
      select: { status: true, emailVerified: true, passwordHash: true, roles: { select: { role: { select: { key: true } }, organisation: { select: { slug: true } } } } },
    });
    expect(admin.status).toBe("ACTIVE");
    expect(admin.emailVerified).not.toBeNull();
    expect(admin.passwordHash).toMatch(/^\$argon2id\$/);
    expect(admin.roles).toEqual([{ role: { key: "SUPER_ADMIN" }, organisation: { slug: SEED_ORG_SLUG } }]);
  });

  it("is idempotent: running it again changes nothing", async () => {
    const before = await snapshot();
    seedTestDatabase(process.env.TEST_DATABASE_URL!);
    expect(await snapshot()).toEqual(before);
  }, 60_000);

  it("restores a system role's bundle if it was changed in the database", async () => {
    const registrar = await db.role.findUniqueOrThrow({ where: { key: "REGISTRAR" } });
    const extra = await db.permission.findUniqueOrThrow({ where: { key: "certificates.issue" } });
    await db.rolePermission.create({ data: { roleId: registrar.id, permissionId: extra.id } });

    seedTestDatabase(process.env.TEST_DATABASE_URL!);

    const keys = await db.rolePermission.findMany({ where: { roleId: registrar.id }, select: { permission: { select: { key: true } } } });
    expect(keys.map((k) => k.permission.key).sort()).toEqual([...ROLES.REGISTRAR.permissions].sort());
  }, 60_000);
});
