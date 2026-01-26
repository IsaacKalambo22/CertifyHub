import type { z } from "zod";
import { isCommonPassword } from "@/infrastructure/security/common-passwords";

export const COMMON_PASSWORD_MESSAGE = "This password is too common and easy to guess. Choose a different one.";

type FieldErrors = Record<string, string[] | undefined>;

/**
 * Validates a form that sets a new password: the schema, then the
 * common-password list. Every use case that sets a password goes through
 * here. (The list is server-only, so it can't be part of the Zod schemas,
 * which client components may import.)
 */
export function parseNewPassword<T extends { password: string }>(
  schema: z.ZodType<T>,
  raw: unknown,
): { success: true; data: T } | { success: false; fieldErrors: FieldErrors } {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { success: false, fieldErrors: parsed.error.flatten().fieldErrors as FieldErrors };
  if (isCommonPassword(parsed.data.password)) return { success: false, fieldErrors: { password: [COMMON_PASSWORD_MESSAGE] } };
  return { success: true, data: parsed.data };
}
