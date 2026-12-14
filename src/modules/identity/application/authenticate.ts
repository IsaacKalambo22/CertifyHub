import "server-only";
import { burnPasswordCheck, verifyPassword } from "@/infrastructure/security/password";
import { loginSchema } from "../domain/credentials";
import { identityStore } from "../server";
import type { UserRepository } from "./ports";

export type AuthenticatedUser = {
  id: string;
  email: string;
  name: string | null;
  sessionVersion: number;
};

/**
 * Verifies email + password. Returns null for every failure so callers can't
 * distinguish "no such user" from "wrong password". Rate limiting is wired in
 * with the sign-in flow (M2 Stage 3/4).
 */
export async function authenticateWithPassword(
  raw: unknown,
  users: UserRepository = identityStore.repositories.users,
): Promise<AuthenticatedUser | null> {
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { email, password } = parsed.data;

  const user = await users.findByEmail(email);

  if (!user?.passwordHash) {
    await burnPasswordCheck(password);
    return null;
  }
  if (!(await verifyPassword(user.passwordHash, password))) return null;
  if (user.status !== "ACTIVE") return null;

  await users.recordLogin(user.id, new Date());
  return { id: user.id, email: user.email, name: user.name, sessionVersion: user.sessionVersion };
}
