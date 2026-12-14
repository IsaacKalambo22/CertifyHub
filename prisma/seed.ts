/**
 * Idempotent seed: organisation, permission catalogue, system roles and the
 * initial super administrator. Safe to run repeatedly (upserts only).
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "@node-rs/argon2";
import { PrismaClient } from "../src/generated/prisma/client";
import { PERMISSIONS, ROLES, ROLE_KEYS } from "../src/lib/permissions/catalogue";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  const slug = process.env.ORGANISATION_SLUG ?? "default";
  const org = await db.organisation.upsert({
    where: { slug },
    update: {},
    create: { slug, name: process.env.ORGANISATION_NAME ?? "CertifyHub Demo Organisation" },
  });

  for (const [key, description] of Object.entries(PERMISSIONS)) {
    await db.permission.upsert({ where: { key }, update: { description }, create: { key, description } });
  }
  const permissionIds = new Map(
    (await db.permission.findMany({ select: { id: true, key: true } })).map((p) => [p.key, p.id]),
  );

  for (const key of ROLE_KEYS) {
    const def = ROLES[key];
    const role = await db.role.upsert({
      where: { key },
      update: { name: def.name, description: def.description, isSystem: true },
      create: { key, name: def.name, description: def.description, isSystem: true },
    });
    // System role bundles are owned by the catalogue: replace them wholesale.
    await db.$transaction([
      db.rolePermission.deleteMany({ where: { roleId: role.id } }),
      db.rolePermission.createMany({
        data: def.permissions.map((p) => ({ roleId: role.id, permissionId: permissionIds.get(p)! })),
      }),
    ]);
  }

  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (email && password) {
    const existing = await db.user.findUnique({ where: { email } });
    const admin =
      existing ??
      (await db.user.create({
        data: {
          email,
          firstName: "Super",
          lastName: "Administrator",
          name: "Super Administrator",
          emailVerified: new Date(),
          passwordHash: await hash(password, {
            algorithm: 2, // Algorithm.Argon2id (const enum; not importable under isolatedModules)
            memoryCost: 19_456,
            timeCost: 2,
            parallelism: 1,
          }),
        },
      }));
    const superAdmin = await db.role.findUniqueOrThrow({ where: { key: "SUPER_ADMIN" } });
    await db.userRole.upsert({
      where: { userId_roleId_organisationId: { userId: admin.id, roleId: superAdmin.id, organisationId: org.id } },
      update: {},
      create: { userId: admin.id, roleId: superAdmin.id, organisationId: org.id },
    });
    console.log(`Super admin ready: ${email}${existing ? " (existing user, password unchanged)" : ""}`);
  } else {
    console.log("SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set: no admin user created.");
  }

  console.log(`Seeded organisation "${org.slug}", ${permissionIds.size} permissions, ${ROLE_KEYS.length} roles.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
