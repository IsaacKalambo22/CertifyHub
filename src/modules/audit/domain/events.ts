import { z } from "zod";

/**
 * The audit event catalogue. Every action has an explicit, strict metadata
 * schema: a key not listed here is rejected (not silently dropped), so a
 * password, token, token hash or secret can never reach audit_log by
 * accident. Add a schema here before recording a new action.
 *
 * Values are limited to identifiers, enums, role keys and timestamps.
 */
const roleKey = z.string().regex(/^[A-Z_]{1,64}$/);
const id = z.string().min(1).max(64);
const userStatus = z.enum(["ACTIVE", "INVITED", "DISABLED"]);
const emailTemplate = z.enum([
  "email_verification",
  "invitation",
  "password_reset",
  "existing_account_notice",
  "password_changed_notice",
]);

export const AUDIT_METADATA_SCHEMAS = {
  "user.registered": z.strictObject({}),
  "user.signed_in": z.strictObject({}),
  // entityId is null when no account has the address; the address itself is never stored.
  "user.sign_in_failed": z.strictObject({}),
  "user.email_verified": z.strictObject({ via: z.enum(["verification_code", "verification_link", "invitation", "password_reset"]) }),
  "user.profile_updated": z.strictObject({ fields: z.array(z.enum(["firstName", "lastName"])).min(1) }),
  "user.status_changed": z.strictObject({ from: userStatus, to: userStatus }),
  "user.password_changed": z.strictObject({}),
  "user.password_reset": z.strictObject({}),
  "user.password_reset_requested": z.strictObject({}),
  "user.sessions_revoked": z.strictObject({ reason: z.enum(["password_changed", "password_reset", "status_changed", "roles_changed", "admin", "user_request"]) }),
  "user.role_assigned": z.strictObject({ roleKey }),
  "user.role_revoked": z.strictObject({ roleKey }),
  "invitation.created": z.strictObject({ invitationId: id, roleKeys: z.array(roleKey), expiresAt: z.iso.datetime() }),
  "invitation.resent": z.strictObject({ invitationId: id, supersededInvitationId: id.optional(), expiresAt: z.iso.datetime() }),
  "invitation.revoked": z.strictObject({ invitationId: id }),
  "invitation.accepted": z.strictObject({ invitationId: id }),
  "email.delivery_failed": z.strictObject({ template: emailTemplate }),
} as const;

export type AuditAction = keyof typeof AUDIT_METADATA_SCHEMAS;
export type AuditMetadata<A extends AuditAction> = z.input<(typeof AUDIT_METADATA_SCHEMAS)[A]>;

export const AUDIT_ENTITY_TYPES = ["User", "Invitation", "Organisation"] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

type EventFor<A extends AuditAction> = {
  action: A;
  organisationId: string;
  /** Null for system or anonymous actions (e.g. self-registration). */
  actorId: string | null;
  entityType: AuditEntityType;
  entityId: string | null;
  metadata: AuditMetadata<A>;
  requestId?: string | null;
  ip?: string | null;
};

export type AuditEvent = { [A in AuditAction]: EventFor<A> }[AuditAction];

export class AuditMetadataError extends Error {
  constructor(action: string, issues: string) {
    super(`Audit metadata for "${action}" is not allowed: ${issues}`);
    this.name = "AuditMetadataError";
  }
}

/** Validates metadata against the action's allowlist. Throws on unknown actions or keys. */
export function parseAuditMetadata(action: string, metadata: unknown): Record<string, unknown> {
  if (!Object.hasOwn(AUDIT_METADATA_SCHEMAS, action)) throw new AuditMetadataError(action, "unknown action");
  const result = AUDIT_METADATA_SCHEMAS[action as AuditAction].safeParse(metadata);
  // Report paths and codes only: never echo the rejected values (they may be secrets).
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.code}${i.path.length ? ` at ${i.path.join(".")}` : ""}${"keys" in i ? ` (${(i.keys as string[]).join(", ")})` : ""}`)
      .join("; ");
    throw new AuditMetadataError(action, issues);
  }
  return result.data as Record<string, unknown>;
}
