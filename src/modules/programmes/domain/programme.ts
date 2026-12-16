import { z } from "zod";
import type { Permission } from "@/lib/permissions";

export const PROGRAMME_STATUSES = ["DRAFT", "PUBLISHED", "IN_PROGRESS", "COMPLETED", "ARCHIVED"] as const;
export type ProgrammeStatus = (typeof PROGRAMME_STATUSES)[number];

export const DELIVERY_MODES = ["IN_PERSON", "ONLINE", "BLENDED"] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];

export const GRADING_MODES = ["NUMERICAL", "PASS_FAIL"] as const;
export type GradingMode = (typeof GRADING_MODES)[number];

// --- Lifecycle (docs/WORKFLOWS.md §2) ----------------------------------------------

/**
 * The only status changes there are. Each moves one step forward; nothing goes
 * back. Starting is manual for now (decided 2026-12-16).
 */
export const PROGRAMME_ACTIONS = {
  publish: { from: "DRAFT", to: "PUBLISHED", permission: "programmes.publish" },
  start: { from: "PUBLISHED", to: "IN_PROGRESS", permission: "programmes.update" },
  complete: { from: "IN_PROGRESS", to: "COMPLETED", permission: "programmes.update" },
  archive: { from: "COMPLETED", to: "ARCHIVED", permission: "programmes.update" },
} as const satisfies Record<string, { from: ProgrammeStatus; to: ProgrammeStatus; permission: Permission }>;
export type ProgrammeAction = keyof typeof PROGRAMME_ACTIONS;

export const isProgrammeAction = (value: unknown): value is ProgrammeAction =>
  typeof value === "string" && Object.hasOwn(PROGRAMME_ACTIONS, value);

/** The step a programme in this status can take next, if any. */
export const nextAction = (status: ProgrammeStatus): ProgrammeAction | null =>
  (Object.keys(PROGRAMME_ACTIONS) as ProgrammeAction[]).find((a) => PROGRAMME_ACTIONS[a].from === status) ?? null;

/** Completed and archived programmes are the record of what happened: read-only. */
export const isEditable = (status: ProgrammeStatus) => status === "DRAFT" || status === "PUBLISHED" || status === "IN_PROGRESS";

/** The code will appear on imports and certificates, so it is fixed once the programme is published. */
export const isCodeLocked = (status: ProgrammeStatus) => status !== "DRAFT";

/** Only before it starts, and (from M3.3) only without enrolments. */
export const isDeletable = (status: ProgrammeStatus) => status === "DRAFT" || status === "PUBLISHED";

// --- Fields -------------------------------------------------------------------

export const PROGRAMME_FIELDS = [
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
] as const;
export type ProgrammeField = (typeof PROGRAMME_FIELDS)[number];

export const GRADING_FIELDS = ["gradingMode", "minimumScore", "maximumScore", "passingScore", "decimalPlaces"] as const satisfies readonly ProgrammeField[];
const SCORE_FIELDS = ["minimumScore", "maximumScore", "passingScore"] as const;

export type ProgrammeValues = {
  code: string;
  title: string;
  description: string | null;
  provider: string | null;
  /** Dates are YYYY-MM-DD: calendar dates, never moments in time. */
  startDate: string | null;
  endDate: string | null;
  /** The last day to register, inclusive. */
  registrationDeadline: string | null;
  /** Null: unlimited. */
  capacity: number | null;
  deliveryMode: DeliveryMode;
  location: string | null;
  selfEnrolmentEnabled: boolean;
  /** Null: certificates don't expire. */
  certificateValidityMonths: number | null;
  gradingMode: GradingMode;
  /** NUMERICAL only; null for PASS_FAIL. A draft may leave them empty. */
  minimumScore: number | null;
  maximumScore: number | null;
  passingScore: number | null;
  decimalPlaces: number;
};

export const CODE_MAX = 20;
export const SCORE_MAX = 99999.99;
export const EARLIEST_DATE = "2000-01-01";
export const LATEST_DATE = "2100-12-31";

const blankToNull = (v: unknown) => (v === undefined || v === null || (typeof v === "string" && v.trim() === "") ? null : v);
/** Missing or blank becomes null. */
const optional = <T extends z.ZodType>(inner: T) => z.preprocess(blankToNull, inner.nullable());
/** Form values are text; tests and imports may pass numbers. */
const asText = (v: unknown) => (typeof v === "number" ? String(v) : v);

const text = (label: string, max: number) =>
  z
    .string({ error: `Enter ${label}` })
    .trim()
    .min(1, `Enter ${label}`)
    .max(max, `Use at most ${max} characters`)
    .refine((v) => !/[\p{Cc}\p{Cf}]/u.test(v), "Remove unsupported characters");

const longText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .transform((v) => v.replace(/\r\n?/g, "\n"))
    .refine((v) => !/[^\P{Cc}\n\t]/u.test(v), "Remove unsupported characters");

const CODE_MESSAGE = `Use 2 to ${CODE_MAX} letters, digits or hyphens, starting with a letter or digit`;
const codeSchema = z
  .string({ error: CODE_MESSAGE })
  .trim()
  .toUpperCase()
  .pipe(z.string().regex(new RegExp(`^[A-Z0-9][A-Z0-9-]{1,${CODE_MAX - 1}}$`), CODE_MESSAGE));

const dateSchema = (message: string) =>
  z.iso.date(message).refine((v) => v >= EARLIEST_DATE && v <= LATEST_DATE, message);

const wholeNumber = (message: string, min: number, max: number) =>
  z.preprocess(
    asText,
    z
      .string({ error: message })
      .trim()
      .regex(/^[0-9]{1,6}$/, message)
      .transform(Number)
      .refine((n) => n >= min && n <= max, message),
  );

const SCORE_MESSAGE = "Enter a score from 0 to 99999.99, with at most 2 decimals";
const scoreSchema = z.preprocess(
  asText,
  z
    .string({ error: SCORE_MESSAGE })
    .trim()
    .regex(/^[0-9]{1,5}(\.[0-9]{1,2})?$/, SCORE_MESSAGE)
    .transform(Number),
);

const decimalsOf = (n: number) => (Number.isInteger(n) ? 0 : String(n).split(".")[1].length);

/**
 * A complete set of programme details: a field left out is stored as empty.
 * Checks each field and how they fit together. Whether the grading is complete
 * enough to publish is a separate question (gradingGaps).
 */
/** Pass/fail has no scores: whatever the (hidden) score fields held is dropped before anything is checked. */
function withoutUnusedScores(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || (raw as Record<string, unknown>).gradingMode !== "PASS_FAIL") return raw;
  return { ...raw, minimumScore: null, maximumScore: null, passingScore: null, decimalPlaces: null };
}

const fieldsSchema = z.object({
    code: codeSchema,
    title: text("a title", 200),
    description: optional(longText(2000)),
    provider: optional(text("a provider", 200)),
    startDate: optional(dateSchema("Enter a valid start date")),
    endDate: optional(dateSchema("Enter a valid end date")),
    registrationDeadline: optional(dateSchema("Enter a valid registration deadline")),
    capacity: optional(wholeNumber("Enter a whole number from 1 to 100000, or leave it empty for no limit", 1, 100_000)),
    deliveryMode: z.enum(DELIVERY_MODES, "Choose how the programme is delivered"),
    location: optional(text("a location", 200)),
    selfEnrolmentEnabled: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean()),
    certificateValidityMonths: optional(wholeNumber("Enter a whole number of months from 1 to 600, or leave it empty", 1, 600)),
    gradingMode: z.enum(GRADING_MODES, "Choose a grading mode"),
    minimumScore: optional(scoreSchema),
    maximumScore: optional(scoreSchema),
    passingScore: optional(scoreSchema),
    decimalPlaces: z.preprocess((v) => blankToNull(v) ?? "0", wholeNumber("Choose 0, 1 or 2 decimal places", 0, 2)),
});

export const programmeSchema = z
  .preprocess(withoutUnusedScores, fieldsSchema)
  // Transforms don't run on invalid fields, so the cross-field checks below only ever see parsed values.
  .transform((v): ProgrammeValues => v)
  .superRefine((v, ctx) => {
    const issue = (path: ProgrammeField, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.startDate && v.endDate && v.endDate < v.startDate) issue("endDate", "The end date can’t be before the start date");
    if (v.registrationDeadline && v.endDate && v.registrationDeadline > v.endDate) {
      issue("registrationDeadline", "Registration must close by the end date");
    }
    for (const field of SCORE_FIELDS) {
      const score = v[field];
      if (score !== null && decimalsOf(score) > v.decimalPlaces) {
        issue(field, v.decimalPlaces === 0 ? "Use a whole number, or allow decimal places" : `Use at most ${v.decimalPlaces} decimal places`);
      }
    }
    const { minimumScore: min, maximumScore: max, passingScore: pass } = v;
    if (min !== null && max !== null && min >= max) issue("maximumScore", "The maximum must be higher than the minimum");
    if (pass !== null && min !== null && pass < min) issue("passingScore", "The passing score can’t be below the minimum");
    if (pass !== null && max !== null && pass > max) issue("passingScore", "The passing score can’t be above the maximum");
  });

/**
 * What still has to be filled in before the programme can be published (or,
 * once published, kept). Empty when the grading is complete.
 */
export function gradingGaps(v: Pick<ProgrammeValues, "gradingMode" | (typeof SCORE_FIELDS)[number]>): Partial<Record<ProgrammeField, string>> {
  if (v.gradingMode === "PASS_FAIL") return {};
  const missing: Record<(typeof SCORE_FIELDS)[number], string> = {
    minimumScore: "Enter the minimum score",
    maximumScore: "Enter the maximum score",
    passingScore: "Enter the passing score",
  };
  return Object.fromEntries(SCORE_FIELDS.filter((f) => v[f] === null).map((f) => [f, missing[f]]));
}

/** Ids come from URLs and forms: anything else can't name a record and never reaches a query. */
export const isRecordId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);

/** A YYYY-MM-DD date in UTC. */
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
