import { randomUUID } from "node:crypto";
import { db } from "@/infrastructure/database/client";
import { hashPassword } from "@/infrastructure/security/password";
import type { RoleKey } from "@/lib/permissions";
import type { UserStatus } from "@/generated/prisma/client";
import { FIXTURE_EMAIL_DOMAIN, FIXTURE_ORG_PREFIX, SEED_ORG_SLUG } from "./constants";

const suffix = () => randomUUID().slice(0, 8);

export const fixtureEmail = (label: string) => `${label}-${suffix()}@${FIXTURE_EMAIL_DOMAIN}`;

export async function seededOrganisationId(): Promise<string> {
  return (await db.organisation.findUniqueOrThrow({ where: { slug: SEED_ORG_SLUG } })).id;
}

export function createOrganisation() {
  const slug = `${FIXTURE_ORG_PREFIX}${suffix()}`;
  return db.organisation.create({ data: { slug, name: `Integration ${slug}` } });
}

export async function createUser(
  options: { email?: string; password?: string; status?: UserStatus; emailVerified?: boolean } = {},
) {
  return db.user.create({
    data: {
      email: options.email ?? fixtureEmail("user"),
      firstName: "Integration",
      lastName: "User",
      name: "Integration User",
      emailVerified: options.emailVerified === false ? null : new Date(),
      status: options.status ?? "ACTIVE",
      passwordHash: options.password ? await hashPassword(options.password) : null,
    },
  });
}

export async function assignRole(userId: string, roleKey: RoleKey, organisationId: string) {
  const role = await db.role.findUniqueOrThrow({ where: { key: roleKey } });
  return db.userRole.create({ data: { userId, roleId: role.id, organisationId } });
}

/** Removes everything this suite's fixtures created. Audit rows, enrolments, imports, participants, programmes and sequences block org deletion (RESTRICT). */
export async function removeFixtures() {
  await db.$transaction([
    // Audit rows written for fixture users in the seeded organisation (registration tests).
    db.auditLog.deleteMany({ where: { actor: { email: { endsWith: `@${FIXTURE_EMAIL_DOMAIN}` } } } }),
    // Rate-limit counters hold no identifying data; the test database keeps none between files.
    db.rateLimitBucket.deleteMany({}),
    db.auditLog.deleteMany({ where: { organisation: { slug: { startsWith: FIXTURE_ORG_PREFIX } } } }),
    // Enrolments first: they hold participants and programmes (RESTRICT). Their history goes with them.
    db.enrolment.deleteMany({ where: { organisation: { slug: { startsWith: FIXTURE_ORG_PREFIX } } } }),
    // Then imports (enrolments point at them; their rows and mappings cascade).
    db.importBatch.deleteMany({ where: { organisation: { slug: { startsWith: FIXTURE_ORG_PREFIX } } } }),
    db.participant.deleteMany({ where: { organisation: { slug: { startsWith: FIXTURE_ORG_PREFIX } } } }),
    db.programme.deleteMany({ where: { organisation: { slug: { startsWith: FIXTURE_ORG_PREFIX } } } }),
    db.numberSequence.deleteMany({ where: { organisation: { slug: { startsWith: FIXTURE_ORG_PREFIX } } } }),
    db.user.deleteMany({ where: { email: { endsWith: `@${FIXTURE_EMAIL_DOMAIN}` } } }),
    db.organisation.deleteMany({ where: { slug: { startsWith: FIXTURE_ORG_PREFIX } } }),
  ]);
}
