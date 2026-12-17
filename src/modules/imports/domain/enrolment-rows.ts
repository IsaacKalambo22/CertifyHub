import type { FieldDefinition, RowError } from "./import";
import { importEmail } from "./participant-rows";

/**
 * Columns of an enrolment import into one programme. Participants must already
 * exist: they are matched by participant number, then by email, never by name.
 */
export const ENROLMENT_IMPORT_FIELDS: readonly FieldDefinition[] = [
  {
    key: "participantNumber",
    label: "Participant number",
    aliases: ["participant no", "participant", "number", "participant id", "pnumber"],
    hint: "P-000123; matched first",
  },
  { key: "email", label: "Email", aliases: ["email address", "e-mail", "mail"], hint: "Used when there is no number" },
];

/** At least one of these must be mapped. */
export const ENROLMENT_IDENTIFIERS = ["participantNumber", "email"] as const;

export type EnrolmentRowKey = { participantNumber: string | null; email: string | null };
export type ParsedEnrolmentRow = { ok: true; key: EnrolmentRowKey } | { ok: false; errors: RowError[] };

export function parseEnrolmentRow(values: Record<string, string>): ParsedEnrolmentRow {
  const errors: RowError[] = [];
  let participantNumber: string | null = null;
  let email: string | null = null;
  if (values.participantNumber) {
    const number = values.participantNumber.toUpperCase().replace(/\s+/g, "");
    if (/^P-[0-9]{6,}$/.test(number)) participantNumber = number;
    else errors.push({ field: "participantNumber", message: "Use a participant number like P-000123" });
  }
  if (values.email) {
    email = importEmail(values.email);
    if (!email) errors.push({ field: "email", message: "Enter a valid email address" });
  }
  if (errors.length === 0 && !participantNumber && !email) {
    errors.push({ field: null, message: "Give a participant number or an email" });
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, key: { participantNumber, email } };
}
