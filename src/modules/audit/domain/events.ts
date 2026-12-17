import { z } from "zod";

/**
 * The audit event catalogue. Every action has an explicit, strict metadata
 * schema: a key not listed here is rejected (not silently dropped), so a
 * password, token, token hash or secret can never reach audit_log by
 * accident. Add a schema here before recording a new action.
 *
 * Metadata values are limited to identifiers, enums, role keys and timestamps,
 * because general activity views show them. Personal values go in `before` and
 * `after` (AUDIT_CHANGE_SCHEMAS), which those views never read.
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

const participantNumber = z.string().regex(/^P-[0-9]{6,}$/);
const participantStatus = z.enum(["ACTIVE", "INACTIVE", "ARCHIVED"]);
const participantField = z.enum([
  "firstName",
  "middleName",
  "lastName",
  "email",
  "phone",
  "gender",
  "dateOfBirth",
  "nationality",
  "address",
]);
const duplicateRule = z.enum(["NAME_AND_DATE_OF_BIRTH", "LAST_NAME_AND_PHONE"]);

const importType = z.enum(["PARTICIPANTS", "ENROLMENTS"]);
const importStatus = z.enum(["UPLOADED", "AWAITING_REVIEW", "READY", "PROCESSING", "COMPLETED", "COMPLETED_WITH_ERRORS", "FAILED", "CANCELLED"]);
const count = z.number().int().min(0);

const programmeCode = z.string().regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/);
const enrolmentNumber = z.string().regex(/^E-[0-9]{6,}$/);
const enrolmentStatus = z.enum(["REGISTERED", "ENROLLED", "IN_PROGRESS", "COMPLETED", "WITHDRAWN", "CANCELLED"]);
const programmeStatus = z.enum(["DRAFT", "PUBLISHED", "IN_PROGRESS", "COMPLETED", "ARCHIVED"]);
const programmeField = z.enum([
  "code",
  "title",
  "description",
  "provider",
  "startDate",
  "endDate",
  "registrationDeadline",
  "capacity",
  "deliveryMode",
  "location",
  "selfEnrolmentEnabled",
  "certificateValidityMonths",
  "gradingMode",
  "minimumScore",
  "maximumScore",
  "passingScore",
  "decimalPlaces",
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
  // importBatchId: created or changed by that import.
  "participant.created": z.strictObject({ participantNumber, importBatchId: id.optional() }),
  "participant.updated": z.strictObject({ fields: z.array(participantField).min(1), importBatchId: id.optional() }),
  "participant.status_changed": z.strictObject({ from: participantStatus, to: participantStatus }),
  // Saved although it resembles other records. The reason staff gave is in `after`.
  "participant.duplicate_overridden": z.strictObject({
    matches: z.array(z.strictObject({ participantId: id, rules: z.array(duplicateRule).min(1) })).min(1),
  }),
  "programme.created": z.strictObject({ code: programmeCode }),
  "programme.updated": z.strictObject({ fields: z.array(programmeField).min(1) }),
  // Starting a programme also starts its enrolled participants; how many is recorded here.
  "programme.status_changed": z.strictObject({ from: programmeStatus, to: programmeStatus, enrolmentsStarted: z.number().int().min(0).optional() }),
  // The programme row is gone; its code keeps the entry readable.
  "programme.deleted": z.strictObject({ code: programmeCode }),
  "enrolment.created": z.strictObject({
    enrolmentNumber,
    participantId: id,
    programmeId: id,
    source: z.enum(["SELF", "ADMIN", "IMPORT"]),
    status: enrolmentStatus,
    importBatchId: id.optional(),
  }),
  // A reason for withdrawing or cancelling is free text, so it goes in `after`.
  "enrolment.status_changed": z.strictObject({ from: enrolmentStatus, to: enrolmentStatus }),
  // The file name may name people, so it goes in `after`.
  "import.created": z.strictObject({ type: importType, format: z.enum(["CSV", "XLSX"]), rowCount: count, programmeId: id.optional() }),
  "import.cancelled": z.strictObject({ from: importStatus }),
  "import.confirmed": z.strictObject({ type: importType }),
  "import.completed": z.strictObject({ status: importStatus, committed: count, skipped: count, failed: count, rejected: count }),
} as const;

/** The fields of a participant, as they were or became. Dates are YYYY-MM-DD. */
const participantValues = z.strictObject({
  firstName: z.string(),
  middleName: z.string().nullable(),
  lastName: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  gender: z.string().nullable(),
  dateOfBirth: z.iso.date().nullable(),
  nationality: z.string().nullable(),
  address: z.string().nullable(),
}).partial();

/** The details of a programme, as they were or became. No personal data, but kept out of metadata like other values. */
const programmeValues = z.strictObject({
  code: programmeCode,
  title: z.string(),
  description: z.string().nullable(),
  provider: z.string().nullable(),
  startDate: z.iso.date().nullable(),
  endDate: z.iso.date().nullable(),
  registrationDeadline: z.iso.date().nullable(),
  capacity: z.number().int().nullable(),
  deliveryMode: z.enum(["IN_PERSON", "ONLINE", "BLENDED"]),
  location: z.string().nullable(),
  selfEnrolmentEnabled: z.boolean(),
  certificateValidityMonths: z.number().int().nullable(),
  gradingMode: z.enum(["NUMERICAL", "PASS_FAIL"]),
  minimumScore: z.number().nullable(),
  maximumScore: z.number().nullable(),
  passingScore: z.number().nullable(),
  decimalPlaces: z.number().int(),
}).partial();

/**
 * Strict schemas for the `before` and `after` columns, for the actions that
 * use them. They may hold personal data: only listEntityHistory() reads them,
 * and its callers decide who may see which field.
 */
export const AUDIT_CHANGE_SCHEMAS = {
  "participant.updated": { before: participantValues, after: participantValues },
  "participant.duplicate_overridden": { before: null, after: z.strictObject({ reason: z.string().min(1).max(500) }) },
  "programme.updated": { before: programmeValues, after: programmeValues },
  "enrolment.status_changed": { before: null, after: z.strictObject({ reason: z.string().min(1).max(500) }).optional() },
  "import.created": { before: null, after: z.strictObject({ fileName: z.string().min(1).max(255) }) },
} as const;

export type AuditAction = keyof typeof AUDIT_METADATA_SCHEMAS;
export type AuditMetadata<A extends AuditAction> = z.input<(typeof AUDIT_METADATA_SCHEMAS)[A]>;

export const AUDIT_ENTITY_TYPES = ["User", "Invitation", "Organisation", "Participant", "Programme", "Enrolment", "ImportBatch"] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

type ParticipantValues = z.input<typeof participantValues>;
type ProgrammeValues = z.input<typeof programmeValues>;
type ChangesFor<A extends AuditAction> = A extends "participant.updated"
  ? { before: ParticipantValues; after: ParticipantValues }
  : A extends "programme.updated"
    ? { before: ProgrammeValues; after: ProgrammeValues }
    : A extends "participant.duplicate_overridden"
      ? { before?: undefined; after: { reason: string } }
      : A extends "enrolment.status_changed"
        ? { before?: undefined; after?: { reason: string } }
        : A extends "import.created"
          ? { before?: undefined; after: { fileName: string } }
          : { before?: undefined; after?: undefined };

type EventFor<A extends AuditAction> = ChangesFor<A> & {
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
  return parseStrict(action, AUDIT_METADATA_SCHEMAS[action as AuditAction], metadata);
}

/** Validates one side of a change. Actions that don't declare it must not send it. */
export function parseAuditChange(action: string, side: "before" | "after", value: unknown): Record<string, unknown> | null {
  const schema = Object.hasOwn(AUDIT_CHANGE_SCHEMAS, action)
    ? AUDIT_CHANGE_SCHEMAS[action as keyof typeof AUDIT_CHANGE_SCHEMAS][side]
    : null;
  // An optional side (e.g. a reason only some changes have) parses to undefined when absent.
  if (schema) return (parseStrict(action, schema, value) as Record<string, unknown> | undefined) ?? null;
  if (value !== undefined) throw new AuditMetadataError(action, `"${side}" values are not expected`);
  return null;
}

function parseStrict(action: string, schema: z.ZodType, value: unknown): Record<string, unknown> {
  const result = schema.safeParse(value);
  // Report paths and codes only: never echo the rejected values (they may be secrets).
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.code}${i.path.length ? ` at ${i.path.join(".")}` : ""}${"keys" in i ? ` (${(i.keys as string[]).join(", ")})` : ""}`)
      .join("; ");
    throw new AuditMetadataError(action, issues);
  }
  return result.data as Record<string, unknown>;
}
