import type { ImportStatus, ImportType, MatchKind, RowAction, RowStatus } from "@/modules/imports";

export const TYPE_LABELS: Record<ImportType, string> = { PARTICIPANTS: "Participants", ENROLMENTS: "Enrolments" };
export const TYPE_PARAMS: Record<ImportType, string> = { PARTICIPANTS: "participants", ENROLMENTS: "enrolments" };

export const IMPORT_STATUS_LABELS: Record<ImportStatus, string> = {
  UPLOADED: "Choose columns",
  AWAITING_REVIEW: "In review",
  READY: "Ready to run",
  PROCESSING: "Running",
  COMPLETED: "Completed",
  COMPLETED_WITH_ERRORS: "Completed with problems",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};

export const IMPORT_STATUS_VARIANTS: Record<ImportStatus, "default" | "secondary" | "destructive" | "outline"> = {
  UPLOADED: "outline",
  AWAITING_REVIEW: "outline",
  READY: "default",
  PROCESSING: "secondary",
  COMPLETED: "secondary",
  COMPLETED_WITH_ERRORS: "destructive",
  FAILED: "destructive",
  CANCELLED: "outline",
};

export const ROW_STATUS_LABELS: Record<RowStatus, string> = {
  VALID: "Ready",
  INVALID: "Invalid",
  DUPLICATE: "Duplicate",
  UNMATCHED: "Unmatched",
  COMMITTED: "Imported",
  SKIPPED: "Skipped",
  FAILED: "Failed",
};

export const ROW_ACTION_LABELS: Record<MatchKind, Partial<Record<RowAction, string>>> = {
  EMAIL: { SKIP: "Skip this row", UPDATE: "Update the existing participant" },
  POSSIBLE: { SKIP: "Skip this row", CREATE: "Create a new participant anyway" },
  ENROLLED: { SKIP: "Skip (already enrolled)" },
};

export const MATCH_TEXT: Record<MatchKind, string> = {
  EMAIL: "Email already used by",
  POSSIBLE: "Resembles",
  ENROLLED: "Already enrolled:",
};

export const RULE_TEXT: Record<string, string> = {
  EMAIL: "same email",
  NAME_AND_DATE_OF_BIRTH: "same name and date of birth",
  LAST_NAME_AND_PHONE: "same last name and phone",
};

export const NOTICES: Record<string, string> = {
  checked: "The rows were checked against the chosen columns.",
  ready: "The import is ready to run.",
  cancelled: "The import was cancelled. Nothing was imported.",
  finished: "The import has run. The results are below.",
};
