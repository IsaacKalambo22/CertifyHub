import { z } from "zod";
import { emailSchema } from "@/modules/identity";
import { COUNTRY_CODES, countryName, participantSchema, type ParticipantValues } from "@/modules/participants";
import type { FieldDefinition, RowError } from "./import";

/** Columns of a participant import. A participant number is never imported: the counter assigns it. */
export const PARTICIPANT_IMPORT_FIELDS: readonly FieldDefinition[] = [
  { key: "firstName", label: "First name", required: true, aliases: ["given name", "forename", "first"], hint: "Required" },
  { key: "middleName", label: "Middle name", aliases: ["middle", "middle names", "other names"], hint: "Optional" },
  { key: "lastName", label: "Last name", required: true, aliases: ["surname", "family name", "last"], hint: "Required" },
  { key: "email", label: "Email", aliases: ["email address", "e-mail", "mail"], hint: "Optional; matched against existing participants" },
  { key: "phone", label: "Phone", aliases: ["phone number", "mobile", "mobile number", "telephone", "tel", "cell"], hint: "Optional, 6 to 15 digits" },
  { key: "gender", label: "Gender", aliases: ["sex"], hint: "Female, Male or Other" },
  { key: "dateOfBirth", label: "Date of birth", aliases: ["dob", "birth date", "birthdate", "born"], hint: "YYYY-MM-DD, or an Excel date" },
  { key: "nationality", label: "Nationality", aliases: ["country", "nationality code", "citizenship"], hint: "Two-letter code (MW) or English name" },
  { key: "address", label: "Address", aliases: ["postal address", "home address"], hint: "Optional" },
];

const GENDER_WORDS: Record<string, "FEMALE" | "MALE" | "OTHER"> = {
  f: "FEMALE",
  female: "FEMALE",
  woman: "FEMALE",
  m: "MALE",
  male: "MALE",
  man: "MALE",
  o: "OTHER",
  other: "OTHER",
};

let countriesByName: Map<string, string> | null = null;
const countryKey = (v: string) => v.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z]/g, "");
function countryCode(value: string): string {
  if (/^[A-Za-z]{2}$/.test(value)) return value.toUpperCase();
  countriesByName ??= new Map([...COUNTRY_CODES].map((code) => [countryKey(countryName(code)), code]));
  return countriesByName.get(countryKey(value)) ?? value;
}

/**
 * A date cell as YYYY-MM-DD. Accepts ISO dates (with or without a time, with
 * dashes or slashes) and, from XLSX files only, Excel day numbers. Day-first
 * and month-first text is ambiguous, so it stays as given and fails validation.
 */
export function importDate(value: string, xlsx: { date1904: boolean } | null): string {
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ][0-9:.]+Z?)?$/.exec(value);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  if (xlsx && /^\d{1,6}(\.0+)?$/.test(value)) {
    const serial = Number(value);
    // Excel's 1900 calendar counts a 29 February 1900 that never existed; day 0 is 30 December 1899 from day 61 on.
    const epoch = xlsx.date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial >= 61 ? 30 : 31);
    return new Date(epoch + serial * 86_400_000).toISOString().slice(0, 10);
  }
  return value;
}

/** Messages for import rows, which can't offer a list to choose from. */
const IMPORT_MESSAGES: Record<string, string> = {
  gender: "Use Female, Male or Other",
  nationality: "Use a two-letter country code (e.g. MW) or the country's English name",
  dateOfBirth: "Use a date in YYYY-MM-DD format, from 1900 to today",
};

export type ParsedParticipantRow = { ok: true; values: ParticipantValues } | { ok: false; errors: RowError[] };

/** Validates one row's mapped values as a new participant. `today` is YYYY-MM-DD. */
export function parseParticipantRow(values: Record<string, string>, today: string, xlsx: { date1904: boolean } | null): ParsedParticipantRow {
  const prepared: Record<string, string> = { ...values };
  if (prepared.gender) prepared.gender = GENDER_WORDS[prepared.gender.toLowerCase()] ?? prepared.gender;
  if (prepared.nationality) prepared.nationality = countryCode(prepared.nationality);
  if (prepared.dateOfBirth) prepared.dateOfBirth = importDate(prepared.dateOfBirth, xlsx);
  // Excel keeps leading zeros only as text; a phone saved as a number arrives as "265999123456" and still passes.

  const parsed = participantSchema(today).safeParse(prepared);
  if (parsed.success) return { ok: true, values: parsed.data };
  return { ok: false, errors: zodRowErrors(parsed.error, IMPORT_MESSAGES) };
}

/** One error per field, first message only, in field order. Never includes the rejected value. */
export function zodRowErrors(error: z.ZodError, overrides: Record<string, string> = {}): RowError[] {
  const errors: RowError[] = [];
  for (const issue of error.issues) {
    const field = typeof issue.path[0] === "string" ? issue.path[0] : null;
    if (errors.some((e) => e.field === field)) continue;
    errors.push({ field, message: (field && overrides[field]) ?? issue.message });
  }
  return errors;
}

/** Emails compare in lower case, as stored. */
export const importEmail = (value: string): string | null => {
  const parsed = emailSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};
