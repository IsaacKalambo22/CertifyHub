import "server-only";
import { hash, verify } from "@node-rs/argon2";

// OWASP baseline for Argon2id: m=19 MiB, t=2, p=1.
const OPTIONS = {
  algorithm: 2, // Algorithm.Argon2id (const enum; not importable under isolatedModules)
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

// Used when no user exists, so failed lookups take as long as wrong passwords.
let dummyHash: Promise<string> | undefined;
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hash("certifyhub-timing-equaliser", OPTIONS);
  await verifyPassword(await dummyHash, password);
}
