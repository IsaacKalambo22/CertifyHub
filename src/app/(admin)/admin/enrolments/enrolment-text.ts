import type { EnrolmentAction, EnrolmentSource, EnrolmentStatus } from "@/modules/enrolments";

export const SOURCE_LABELS: Record<EnrolmentSource, string> = { SELF: "Self-enrolled", ADMIN: "Staff", IMPORT: "Import" };

export const STATUS_LABELS: Record<EnrolmentStatus, string> = {
  REGISTERED: "Awaiting confirmation",
  ENROLLED: "Enrolled",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  WITHDRAWN: "Withdrawn",
  CANCELLED: "Cancelled",
};

/** The list's filter chips: "" is every active enrolment. */
export const STATUS_FILTER_LABELS: Record<string, string> = {
  "": "Active",
  all: "All",
  ...Object.fromEntries(Object.entries(STATUS_LABELS).map(([s, label]) => [s.toLowerCase(), label])),
};

export const ACTION_LABELS: Record<EnrolmentAction, string> = {
  confirm: "Confirm",
  start: "Mark as started",
  complete: "Mark as completed",
  withdraw: "Record withdrawal",
  cancel: "Cancel enrolment",
};

export const ACTION_HELP: Record<EnrolmentAction, string> = {
  confirm: "Accept this self-enrolment.",
  start: "The participant has started the programme.",
  complete: "The participant has finished the programme. This can’t be undone.",
  withdraw: "The participant left. Say why; this can’t be undone, but they can be enrolled again.",
  cancel: "Staff decided, or the enrolment was a mistake. Say why; this can’t be undone.",
};
