import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { assignRole, createOrganisation, createUser, fixtureEmail, removeFixtures } from "./support/fixtures";

afterAll(removeFixtures);

describe("users", () => {
  it("defaults to ACTIVE, session version 0, unverified email and no password", async () => {
    const user = await db.user.create({ data: { email: fixtureEmail("defaults"), firstName: "Default", lastName: "User" } });
    expect(user).toMatchObject({ status: "ACTIVE", sessionVersion: 0, emailVerified: null, passwordHash: null, lastLoginAt: null });
  });

  it("enforces a unique email at the database level", async () => {
    const email = fixtureEmail("dup");
    await createUser({ email });
    await expect(createUser({ email })).rejects.toMatchObject({ code: "P2002" });
  });

  it("persists status changes", async () => {
    const user = await createUser();
    await db.user.update({ where: { id: user.id }, data: { status: "DISABLED" } });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).status).toBe("DISABLED");
  });

  it("rejects a status outside the UserStatus enum", async () => {
    const user = await createUser();
    await expect(
      db.$executeRaw`UPDATE "user" SET status = 'SUSPENDED' WHERE id = ${user.id}`,
    ).rejects.toThrow();
  });

  it("increments the session version atomically under concurrent bumps", async () => {
    const user = await createUser();
    await Promise.all(
      Array.from({ length: 10 }, () =>
        db.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } }),
      ),
    );
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).sessionVersion).toBe(10);
  });

  it("removes a deleted user's role assignments and reset tokens (cascade)", async () => {
    const org = await createOrganisation();
    const user = await createUser();
    await assignRole(user.id, "REGISTRAR", org.id);
    await db.passwordResetToken.create({
      data: { userId: user.id, tokenHash: `hash-${user.id}`, expiresAt: new Date(Date.now() + 60_000) },
    });

    await db.user.delete({ where: { id: user.id } });

    expect(await db.userRole.count({ where: { userId: user.id } })).toBe(0);
    expect(await db.passwordResetToken.count({ where: { userId: user.id } })).toBe(0);
  });

  it("enforces unique password-reset token hashes", async () => {
    const user = await createUser();
    const data = { userId: user.id, tokenHash: `same-${user.id}`, expiresAt: new Date(Date.now() + 60_000) };
    await db.passwordResetToken.create({ data });
    await expect(db.passwordResetToken.create({ data })).rejects.toMatchObject({ code: "P2002" });
  });
});
