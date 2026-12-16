import "server-only";
import { requirePermission } from "@/lib/auth/dal";
import { DomainError } from "@/lib/errors";
import type { Permission } from "@/lib/permissions";

/** Result shape shared by the admin forms. */
export type AdminActionState = { ok?: string; error?: string; fieldErrors?: Record<string, string[] | undefined> };

/** One text field of a submitted form; anything else counts as empty. */
export const formText = (formData: FormData, key: string): string => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};

/** Runs an admin action: permission first, domain errors become messages (never stack traces). */
export async function guarded<S extends AdminActionState>(
  permission: Permission,
  work: (actor: { userId: string; organisationId: string }) => Promise<S>,
): Promise<S | { error: string }> {
  try {
    const actor = await requirePermission(permission);
    return await work({ userId: actor.userId, organisationId: actor.organisationId });
  } catch (error) {
    if (error instanceof DomainError) return { error: error.message };
    throw error;
  }
}
