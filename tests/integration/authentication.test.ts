import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { authenticateWithPassword } from "@/modules/identity/application/authenticate";
import { createUser, fixtureEmail, removeFixtures } from "./support/fixtures";

afterAll(removeFixtures);

const PASSWORD = "correct horse battery staple";

describe("authenticateWithPassword", () => {
  it("stores an Argon2id hash, never the password itself", async () => {
    const user = await createUser({ password: PASSWORD });
    const stored = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
    expect(stored.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(stored.passwordHash).not.toContain(PASSWORD);
  });

  it("signs in with the correct password, returns the session version and records the login", async () => {
    const user = await createUser({ password: PASSWORD });
    await db.user.update({ where: { id: user.id }, data: { sessionVersion: 4 } });

    const result = await authenticateWithPassword({ email: user.email, password: PASSWORD });

    expect(result).toEqual({ id: user.id, email: user.email, name: user.name, sessionVersion: 4 });
    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.lastLoginAt).not.toBeNull();
  });

  it("normalises the email (case and whitespace)", async () => {
    const user = await createUser({ password: PASSWORD });
    const result = await authenticateWithPassword({ email: `  ${user.email.toUpperCase()} `, password: PASSWORD });
    expect(result?.id).toBe(user.id);
  });

  it("rejects an incorrect password without recording a login", async () => {
    const user = await createUser({ password: PASSWORD });
    expect(await authenticateWithPassword({ email: user.email, password: "wrong password!!" })).toBeNull();
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).lastLoginAt).toBeNull();
  });

  it("rejects an unknown email", async () => {
    expect(await authenticateWithPassword({ email: fixtureEmail("nobody"), password: PASSWORD })).toBeNull();
  });

  it.each(["DISABLED", "INVITED"] as const)("rejects a %s user even with the correct password", async (status) => {
    const user = await createUser({ password: PASSWORD, status });
    expect(await authenticateWithPassword({ email: user.email, password: PASSWORD })).toBeNull();
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).lastLoginAt).toBeNull();
  });

  it("rejects an account that has no password set", async () => {
    const user = await createUser();
    expect(await authenticateWithPassword({ email: user.email, password: PASSWORD })).toBeNull();
  });

  it("rejects malformed input without touching the database", async () => {
    expect(await authenticateWithPassword({ email: "not-an-email", password: PASSWORD })).toBeNull();
    expect(await authenticateWithPassword(null)).toBeNull();
  });
});
