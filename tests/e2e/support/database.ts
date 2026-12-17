import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { config } from "dotenv";
import { Client } from "pg";
import type { RoleKey } from "../../../src/lib/permissions/catalogue";
import { assertConnectedToTestDatabase, assertTestDatabaseUrl } from "../../integration/support/test-database";
import { E2E_EMAIL_DOMAIN } from "./constants";

config({ quiet: true });

/** Runs work on the test database, after checking (by URL and by asking the server) that it is the test database. */
export async function withTestDatabase<T>(work: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: assertTestDatabaseUrl(process.env.TEST_DATABASE_URL) });
  await client.connect();
  try {
    const { rows } = await client.query<{ db: string }>("SELECT current_database() AS db");
    assertConnectedToTestDatabase(rows[0].db);
    return await work(client);
  } finally {
    await client.end();
  }
}

export const uniqueEmail = (label: string) => `${label}-${randomUUID().slice(0, 8)}@${E2E_EMAIL_DOMAIN}`;

export const PASSWORD = "an ordinary e2e passphrase";

export type TestUser = { id: string; email: string; password: string; name: string };

/** An ACTIVE, verified user with the given roles in the seeded organisation (none: a non-member). */
export async function createUser(label: string, roles: RoleKey[]): Promise<TestUser> {
  const id = `e2e-${randomUUID()}`;
  const email = uniqueEmail(label);
  const lastName = email.split("@")[0];
  const passwordHash = await hash(PASSWORD, { algorithm: 2, memoryCost: 19_456, timeCost: 2, parallelism: 1 });
  await withTestDatabase(async (db) => {
    await db.query(
      `INSERT INTO "user" (id, first_name, last_name, name, email, email_verified, password_hash, status, session_version, created_at, updated_at)
       VALUES ($1, 'Test', $2, $3, $4, now(), $5, 'ACTIVE', 0, now(), now())`,
      [id, lastName, `Test ${lastName}`, email, passwordHash],
    );
    const { rowCount } = await db.query(
      `INSERT INTO user_role (user_id, role_id, organisation_id)
       SELECT $1, r.id, o.id FROM role r, organisation o WHERE r.key = ANY($2) AND o.slug = 'default'`,
      [id, roles],
    );
    if (rowCount !== roles.length) throw new Error("Seeded roles missing");
  });
  return { id, email, password: PASSWORD, name: `Test ${lastName}` };
}

/** The user's audit trail (as subject or actor), oldest first, without sign-ins. */
export async function auditActions(userId: string): Promise<string[]> {
  return withTestDatabase(async (db) => {
    const { rows } = await db.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE (entity_id = $1 OR actor_id = $1) AND action NOT LIKE 'user.sign%' ORDER BY at`,
      [userId],
    );
    return rows.map((r) => r.action);
  });
}

export async function findUser(email: string) {
  return withTestDatabase(async (db) => {
    const { rows } = await db.query<{ id: string; status: string; email_verified: Date | null; roles: string[] }>(
      `SELECT u.id, u.status, u.email_verified,
              COALESCE(array_agg(r.key ORDER BY r.key) FILTER (WHERE r.key IS NOT NULL), '{}') AS roles
       FROM "user" u LEFT JOIN user_role ur ON ur.user_id = u.id LEFT JOIN role r ON r.id = ur.role_id
       WHERE u.email = $1 GROUP BY u.id`,
      [email],
    );
    return rows[0] ?? null;
  });
}

export async function removeE2eData(): Promise<void> {
  await withTestDatabase(async (db) => {
    const users = `SELECT id FROM "user" WHERE email LIKE '%@${E2E_EMAIL_DOMAIN}'`;
    await db.query("BEGIN");
    await db.query(
      `DELETE FROM audit_log WHERE actor_id IN (${users}) OR entity_id IN (${users})
         OR entity_id IN (SELECT id FROM invitation WHERE user_id IN (${users}))`,
    );
    await db.query(
      `DELETE FROM enrolment WHERE created_by_id IN (${users})
         OR participant_id IN (SELECT id FROM participant WHERE created_by_id IN (${users}))
         OR programme_id IN (SELECT id FROM programme WHERE created_by_id IN (${users}))`,
    );
    await db.query(`DELETE FROM import_batch WHERE uploaded_by_id IN (${users})`);
    await db.query(`DELETE FROM participant WHERE created_by_id IN (${users})`);
    await db.query(`DELETE FROM programme WHERE created_by_id IN (${users})`);
    await db.query(`DELETE FROM "user" WHERE id IN (${users})`);
    await db.query("DELETE FROM rate_limit_bucket");
    await db.query("COMMIT");
  });
}

/** An ACTIVE participant in the seeded organisation, created by `owner` (so cleanup finds it). The number is outside the real counter's range. */
export async function createParticipantRow(owner: TestUser, firstName: string, lastName: string): Promise<{ id: string; participantNumber: string }> {
  const id = `e2e-${randomUUID()}`;
  const participantNumber = `P-9${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
  const key = (v: string) => v.toLowerCase();
  await withTestDatabase((db) =>
    db.query(
      `INSERT INTO participant (id, organisation_id, participant_number, first_name, last_name, status, name_key, last_name_key, search_text, created_by_id, updated_by_id, updated_at)
       SELECT $1, o.id, $2, $3, $4, 'ACTIVE', $5, $6, $7, $8, $8, now() FROM organisation o WHERE o.slug = 'default'`,
      [id, participantNumber, firstName, lastName, `${key(firstName)} ${key(lastName)}`, key(lastName), `${key(firstName)} ${key(lastName)} ${participantNumber.toLowerCase()}`, owner.id],
    ),
  );
  return { id, participantNumber };
}

/** A pass/fail programme in the seeded organisation with the given status, created by `owner`. */
export async function createProgrammeRow(owner: TestUser, code: string, title: string, status: "PUBLISHED" | "IN_PROGRESS", capacity: number | null = null): Promise<string> {
  const id = `e2e-${randomUUID()}`;
  await withTestDatabase(async (db) => {
    await db.query(
      `INSERT INTO programme (id, organisation_id, code, title, delivery_mode, capacity, status, created_by_id, updated_by_id, updated_at)
       SELECT $1, o.id, $2, $3, 'ONLINE', $4, $5, $6, $6, now() FROM organisation o WHERE o.slug = 'default'`,
      [id, code, title, capacity, status, owner.id],
    );
    await db.query(`INSERT INTO programme_grading (programme_id, mode) VALUES ($1, 'PASS_FAIL')`, [id]);
  });
  return id;
}
