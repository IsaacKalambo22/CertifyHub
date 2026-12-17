import { STAGED_DATA_DAYS } from "./limits";

export const IMPORT_TYPES = ["PARTICIPANTS", "ENROLMENTS"] as const;
export type ImportType = (typeof IMPORT_TYPES)[number];
export const isImportType = (v: unknown): v is ImportType => (IMPORT_TYPES as readonly unknown[]).includes(v);

/** The file is read when uploaded, so the documented PARSING step is never stored. */
export const IMPORT_STATUSES = [
  "UPLOADED",
  "AWAITING_REVIEW",
  "READY",
  "PROCESSING",
  "COMPLETED",
  "COMPLETED_WITH_ERRORS",
  "FAILED",
  "CANCELLED",
] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

export const ROW_STATUSES = ["VALID", "INVALID", "DUPLICATE", "UNMATCHED", "COMMITTED", "SKIPPED", "FAILED"] as const;
export type RowStatus = (typeof ROW_STATUSES)[number];

/** Staff's decision for a DUPLICATE row. */
export const ROW_ACTIONS = ["SKIP", "UPDATE", "CREATE"] as const;
export type RowAction = (typeof ROW_ACTIONS)[number];
export const isRowAction = (v: unknown): v is RowAction => (ROW_ACTIONS as readonly unknown[]).includes(v);

export const FINAL_STATUSES: readonly ImportStatus[] = ["COMPLETED", "COMPLETED_WITH_ERRORS", "FAILED", "CANCELLED"];
export const isFinalImport = (s: ImportStatus) => FINAL_STATUSES.includes(s);
/** Before processing starts, a batch can still be abandoned. */
export const isCancellable = (s: ImportStatus) => s === "UPLOADED" || s === "AWAITING_REVIEW" || s === "READY";
/** Columns can be (re)mapped until the batch is marked ready. */
export const isMappable = (s: ImportStatus) => s === "UPLOADED" || s === "AWAITING_REVIEW";

/** What a row's problem is about: a field key, or null for the row as a whole. Never holds a cell value. */
export type RowError = { field: string | null; message: string };

/**
 * Existing records a row runs into.
 * EMAIL: a participant already has the row's email (participant imports: skip or update).
 * POSSIBLE: participants that resemble the row (participant imports: skip or create anyway, with a reason).
 * ENROLLED: the participant is already in the programme (enrolment imports: skipped).
 */
export type MatchKind = "EMAIL" | "POSSIBLE" | "ENROLLED";
export type RowMatches = { kind: MatchKind; participants: Array<{ id: string; participantNumber: string; rules: string[] }> };

/** The actions staff may choose for a duplicate of this kind; the first is the default. */
export const actionsForMatch = (kind: MatchKind): readonly RowAction[] =>
  kind === "EMAIL" ? ["SKIP", "UPDATE"] : kind === "POSSIBLE" ? ["SKIP", "CREATE"] : ["SKIP"];

export type FieldDefinition = {
  key: string;
  label: string;
  required?: boolean;
  /** Other header names that mean this field, compared without case, spaces or punctuation. */
  aliases: readonly string[];
  /** Shown next to the mapping and in the template. */
  hint: string;
};

/** "Date of Birth", "date_of_birth" and "DateOfBirth" are the same header. */
export const headerKey = (header: string) =>
  header
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** One field per column, suggested from the headers. Each field is used once, by the first column that names it. */
export function suggestMapping(headers: readonly string[], fields: readonly FieldDefinition[]): Array<string | null> {
  const used = new Set<string>();
  return headers.map((header) => {
    const key = headerKey(header);
    const field = fields.find(
      (f) => !used.has(f.key) && [f.key, f.label, ...f.aliases].some((name) => headerKey(name) === key),
    );
    if (!field) return null;
    used.add(field.key);
    return field.key;
  });
}

export type MappingProblem = { kind: "unknown_field"; column: number } | { kind: "used_twice"; field: string } | { kind: "missing"; field: string };

/** A mapping is usable when every field is known, none is used twice, and the required ones are there. */
export function mappingProblems(
  mapping: ReadonlyArray<string | null>,
  fields: readonly FieldDefinition[],
  requireOneOf?: readonly string[],
): MappingProblem[] {
  const problems: MappingProblem[] = [];
  const seen = new Set<string>();
  mapping.forEach((field, column) => {
    if (field === null) return;
    if (!fields.some((f) => f.key === field)) problems.push({ kind: "unknown_field", column });
    else if (seen.has(field)) problems.push({ kind: "used_twice", field });
    seen.add(field);
  });
  for (const f of fields) if (f.required && !seen.has(f.key)) problems.push({ kind: "missing", field: f.key });
  if (requireOneOf && !requireOneOf.some((k) => seen.has(k))) problems.push({ kind: "missing", field: requireOneOf.join("|") });
  return problems;
}

/** The mapped cells of a row, by field: trimmed, control characters other than line breaks removed, blanks left out. */
export function mappedValues(cells: readonly string[], mapping: ReadonlyArray<string | null>): Record<string, string> {
  const values: Record<string, string> = {};
  mapping.forEach((field, column) => {
    if (field === null) return;
    const value = (cells[column] ?? "").replace(/[^\P{Cc}\n\t]/gu, "").trim();
    if (value !== "") values[field] = value;
  });
  return values;
}

export const dataExpiryFor = (uploadedAt: Date) => new Date(uploadedAt.getTime() + STAGED_DATA_DAYS * 24 * 60 * 60 * 1000);

/** Totals once processed. Rejected rows (invalid or unmatched) were never attempted. */
export type ImportSummary = { committed: number; skipped: number; failed: number; rejected: number };

export function finalStatus(summary: ImportSummary): ImportStatus {
  if (summary.committed === 0 && summary.failed > 0) return "FAILED";
  return summary.failed > 0 || summary.rejected > 0 ? "COMPLETED_WITH_ERRORS" : "COMPLETED";
}

/** Sanitised for display and storage: no folders, no control characters, at most 255 characters with the extension kept. */
export function sanitiseFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim();
  if (cleaned.length <= 255) return cleaned || "upload";
  const extension = /\.[A-Za-z0-9]{1,5}$/.exec(cleaned)?.[0] ?? "";
  return cleaned.slice(0, 255 - extension.length) + extension;
}

/** Ids come from URLs and forms: anything else can't name a record and never reaches a query. */
export const isRecordId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);

/** The key a confirming form sends, so a double submit runs the import once. */
export const isIdempotencyKey = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(value);

/** What each import type needs (kept in step with the definitions' `permissions`). */
export const IMPORT_PERMISSIONS = {
  PARTICIPANTS: ["participants.import", "participants.read"],
  ENROLMENTS: ["enrolments.manage", "participants.read", "programmes.read"],
} as const satisfies Record<ImportType, readonly string[]>;

/** The import types someone with these permissions may run and view. */
export const importTypesFor = (permissions: ReadonlySet<string>): ImportType[] =>
  IMPORT_TYPES.filter((type) => IMPORT_PERMISSIONS[type].every((p) => permissions.has(p)));
