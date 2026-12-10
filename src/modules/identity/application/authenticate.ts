import "server-only";
import { db } from "@/infrastructure/database/client";
import { burnPasswordCheck, verifyPassword } from "@/infrastructure/security/password";
import { loginSchema } from "../domain/credentials";

export type AuthenticatedUser = {
  id: string;
  email: string;
  name: string | null;
  sessionVersion: number;
};

/**
 * Verifies email + password. Returns null for every failure so callers can't
 * distinguish "no such user" from "wrong password". Rate limiting lands in M2.
 */
export async function authenticateWithPassword(raw: unknown): Promise<AuthenticatedUser | null> {
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { email, password } = parsed.data;

  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true, passwordHash: true, status: true, sessionVersion: true },
  });

  if (!user?.passwordHash) {
    await burnPasswordCheck(password);
    return null;
  }
  if (!(await verifyPassword(user.passwordHash, password))) return null;
  if (user.status !== "ACTIVE") return null;

  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return { id: user.id, email: user.email, name: user.name, sessionVersion: user.sessionVersion };
}
