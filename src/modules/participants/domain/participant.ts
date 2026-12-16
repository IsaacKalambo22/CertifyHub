import { z } from "zod";
import { emailSchema, personNameSchema } from "@/modules/identity";
import { COUNTRY_CODES } from "./countries";

export const PARTICIPANT_STATUSES = ["ACTIVE", "INACTIVE", "ARCHIVED"] as const;
export type ParticipantStatus = (typeof PARTICIPANT_STATUSES)[number];

export const GENDERS = ["FEMALE", "MALE", "OTHER"] as const;
export type Gender = (typeof GENDERS)[number];

/** Archiving is reversible, but only back to ACTIVE, as a deliberate step. */
const TRANSITIONS: Record<ParticipantStatus, readonly ParticipantStatus[]> = {
  ACTIVE: ["INACTIVE", "ARCHIVED"],
  INACTIVE: ["ACTIVE", "ARCHIVED"],
  ARCHIVED: ["ACTIVE"],
};

export const canChangeParticipantStatus = (from: ParticipantStatus, to: ParticipantStatus) => TRANSITIONS[from].includes(to);

/** "P-000001". Longer once an organisation passes 999,999. */
export const formatParticipantNumber = (value: number) => `P-${String(value).padStart(6, "0")}`;

// --- Fields -------------------------------------------------------------------

/** Who the person is and how to reach them: everyone with `participants.read`. */
export const IDENTITY_FIELDS = ["firstName", "middleName", "lastName", "email", "phone"] as const;
/** Personal details: only `participants.update`. */
export const PERSONAL_FIELDS = ["gender", "dateOfBirth", "nationality", "address"] as const;
export const PARTICIPANT_FIELDS = [...IDENTITY_FIELDS, ...PERSONAL_FIELDS] as const;
export type ParticipantField = (typeof PARTICIPANT_FIELDS)[number];
export const isPersonalField = (field: string) => (PERSONAL_FIELDS as readonly string[]).includes(field);

export type ParticipantValues = {
  firstName: string;
  middleName: string | null;
  lastName: string;
  email: string | null;
  phone: string | null;
  gender: Gender | null;
  /** YYYY-MM-DD: a calendar date, never a moment in time. */
  dateOfBirth: string | null;
  nationality: string | null;
  address: string | null;
};

/** Missing or blank becomes null. */
const optional = <T extends z.ZodType>(inner: T) =>
  z.preprocess((v) => (v === undefined || (typeof v === "string" && v.trim() === "") ? null : v), inner.nullable());

const PHONE_MESSAGE = "Enter 6 to 15 digits, e.g. +265 999 123 456";
const DATE_MESSAGE = "Enter a valid date of birth";
export const EARLIEST_DATE_OF_BIRTH = "1900-01-01";

/** "+265 (0) 999-123" style separators are dropped; an international "00" prefix becomes "+". */
const phoneSchema = z
  .string({ error: PHONE_MESSAGE })
  .max(40, PHONE_MESSAGE)
  .transform((v) => v.replace(/[\s().\-/]/g, "").replace(/^00/, "+"))
  .pipe(z.string().regex(/^\+?[0-9]{6,15}$/, PHONE_MESSAGE));

/** A complete participant: a field left out is stored as empty. `today` is YYYY-MM-DD. */
export const participantSchema = (today: string) =>
  z.object({
    firstName: personNameSchema("first name", "Enter a first name"),
    middleName: optional(personNameSchema("middle name", "Enter a middle name")),
    lastName: personNameSchema("last name", "Enter a last name"),
    email: optional(emailSchema),
    phone: optional(phoneSchema),
    gender: optional(z.enum(GENDERS, "Choose an option from the list")),
    dateOfBirth: optional(
      z.iso.date(DATE_MESSAGE).refine((v) => v >= EARLIEST_DATE_OF_BIRTH && v <= today, DATE_MESSAGE),
    ),
    nationality: optional(z.string().refine((v) => COUNTRY_CODES.has(v), "Choose a country from the list")),
    address: optional(
      z
        .string()
        .trim()
        .max(500, "Use at most 500 characters")
        .transform((v) => v.replace(/\r\n?/g, "\n"))
        .refine((v) => !/[^\P{Cc}\n\t]/u.test(v), "Remove unsupported characters"),
    ),
  }) satisfies z.ZodType<ParticipantValues>;

/** Ids come from URLs and forms: anything else can't name a record and never reaches a query. */
export const isRecordId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);

// --- Derived keys ---------------------------------------------------------------

/** Case, accents, apostrophes and punctuation ignored: "  O’Brien-Núñez " → "obrien nunez". */
export function normaliseName(value: string): string {
  const key = value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’‘ʼ`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return key || value.trim().toLowerCase();
}

export const nameKey = (first: string, last: string) => `${normaliseName(first)} ${normaliseName(last)}`;

/** What the directory searches: names, email and number. Never personal details or phone. */
export function searchText(p: Pick<ParticipantValues, "firstName" | "middleName" | "lastName" | "email">, participantNumber: string): string {
  return [normaliseName([p.firstName, p.middleName, p.lastName].filter(Boolean).join(" ")), p.email, participantNumber.toLowerCase()]
    .filter(Boolean)
    .join(" ");
}

/**
 * The words of a search; each must occur. A word that can only be a name also
 * matches with its accents and punctuation removed (as `normalised` parts).
 * Emails and numbers match as typed.
 */
export function searchTerms(query: string): Array<{ raw: string; normalised: string[] | null }> {
  return query
    .replace(/\p{Cc}/gu, " ")
    .slice(0, 100)
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8)
    .map((raw) => ({ raw, normalised: /[@\p{N}]/u.test(raw) ? null : normaliseName(raw).split(" ") }));
}

// --- Possible duplicates ----------------------------------------------------------

export const DUPLICATE_RULES = ["NAME_AND_DATE_OF_BIRTH", "LAST_NAME_AND_PHONE"] as const;
export type DuplicateRule = (typeof DUPLICATE_RULES)[number];

type Comparable = Pick<ParticipantValues, "firstName" | "lastName" | "phone" | "dateOfBirth">;

/** The last 8 digits, so 0999 123 456 and +265 999 123 456 compare equal. Good enough for a warning, not for identity. */
export const phoneTail = (phone: string) => phone.replace(/\D/g, "").slice(-8);

/**
 * Why two records may be the same person. Only ever a warning: real people
 * share names, birth dates and phones, so staff decide. First and last name
 * also match when swapped, a common entry mistake.
 */
export function matchingRules(a: Comparable, b: Comparable, rules: readonly DuplicateRule[] = DUPLICATE_RULES): DuplicateRule[] {
  const key = nameKey(a.firstName, a.lastName);
  const sameName = key === nameKey(b.firstName, b.lastName) || key === nameKey(b.lastName, b.firstName);
  const matches: Record<DuplicateRule, boolean> = {
    NAME_AND_DATE_OF_BIRTH: sameName && a.dateOfBirth !== null && a.dateOfBirth === b.dateOfBirth,
    LAST_NAME_AND_PHONE:
      normaliseName(a.lastName) === normaliseName(b.lastName) && !!a.phone && !!b.phone && phoneTail(a.phone) === phoneTail(b.phone),
  };
  return rules.filter((rule) => matches[rule]);
}

/** The rules an edit can newly trigger. Saving unrelated changes doesn't ask again about a match staff already accepted. */
export function rulesAffectedBy(changed: readonly ParticipantField[]): DuplicateRule[] {
  const has = (...fields: ParticipantField[]) => fields.some((f) => changed.includes(f));
  return DUPLICATE_RULES.filter((rule) =>
    rule === "NAME_AND_DATE_OF_BIRTH" ? has("firstName", "lastName", "dateOfBirth") : has("lastName", "phone"),
  );
}

export const overrideReasonSchema = z
  .string({ error: "Say why this is a different person" })
  .trim()
  .min(5, "Say why this is a different person (at least 5 characters)")
  .max(500, "Use at most 500 characters");
