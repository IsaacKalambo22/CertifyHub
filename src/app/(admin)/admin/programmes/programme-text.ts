import type { DeliveryMode, GradingMode, ProgrammeAction, ProgrammeField, ProgrammeStatus } from "@/modules/programmes";

export const FIELD_LABELS: Record<ProgrammeField, string> = {
  code: "Code",
  title: "Title",
  description: "Description",
  provider: "Provider",
  startDate: "Start date",
  endDate: "End date",
  registrationDeadline: "Registration deadline",
  capacity: "Capacity",
  deliveryMode: "Delivery mode",
  location: "Location",
  selfEnrolmentEnabled: "Self-enrolment",
  certificateValidityMonths: "Certificate validity",
  gradingMode: "Grading mode",
  minimumScore: "Minimum score",
  maximumScore: "Maximum score",
  passingScore: "Passing score",
  decimalPlaces: "Decimal places",
};

export const DELIVERY_LABELS: Record<DeliveryMode, string> = { IN_PERSON: "In person", ONLINE: "Online", BLENDED: "Blended" };

export const GRADING_LABELS: Record<GradingMode, string> = { NUMERICAL: "Numerical score", PASS_FAIL: "Pass or fail" };

export const ACTION_LABELS: Record<ProgrammeAction, string> = { publish: "Publish", start: "Start", complete: "Complete", archive: "Archive" };

export const STATUS_HELP: Record<ProgrammeStatus, string> = {
  DRAFT: "Only staff see a draft. Publish it when the details and grading are complete; everything can still be changed until then.",
  PUBLISHED: "Open for enrolment. Start it when the training begins. The code is now fixed.",
  IN_PROGRESS: "The training is under way. Complete it when it has ended; that records today as the completion date.",
  COMPLETED: "Finished, and read-only. Archive it when it no longer needs attention.",
  ARCHIVED: "Kept for the record, read-only, and hidden from the default list.",
};

const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
/** A YYYY-MM-DD calendar date. */
export const formatDay = (day: string | null) => (day ? DATE.format(new Date(`${day}T00:00:00Z`)) : null);

export function dateRange(start: string | null, end: string | null): string {
  if (start && end) return start === end ? formatDay(start)! : `${formatDay(start)} – ${formatDay(end)}`;
  if (start) return `From ${formatDay(start)}`;
  if (end) return `Until ${formatDay(end)}`;
  return "Dates not set";
}

/** A score shown with the programme's decimal places. */
export const formatScore = (score: number | null, decimals: number) => (score === null ? null : score.toFixed(decimals));

type FormSource = { [F in ProgrammeField]: string | number | boolean | null };

/** A programme's values as the form shows them. */
export const formValues = (p: FormSource) =>
  Object.fromEntries(
    (Object.keys(FIELD_LABELS) as ProgrammeField[]).map((f) => {
      const v = p[f];
      return [f, typeof v === "boolean" ? (v ? "on" : "") : v === null ? "" : String(v)];
    }),
  ) as Record<ProgrammeField, string>;
