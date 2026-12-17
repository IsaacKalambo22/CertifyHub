import { z } from "zod";
import type { ProgrammeStatus } from "@/modules/programmes";

export const ENROLMENT_STATUSES = ["REGISTERED", "ENROLLED", "IN_PROGRESS", "COMPLETED", "WITHDRAWN", "CANCELLED"] as const;
export type EnrolmentStatus = (typeof ENROLMENT_STATUSES)[number];

export const ENROLMENT_SOURCES = ["SELF", "ADMIN", "IMPORT"] as const;
export type EnrolmentSource = (typeof ENROLMENT_SOURCES)[number];

/** Everything but withdrawn and cancelled: holds a place and blocks a second enrolment (BR-004). */
export const ACTIVE_ENROLMENT_STATUSES = ["REGISTERED", "ENROLLED", "IN_PROGRESS", "COMPLETED"] as const satisfies readonly EnrolmentStatus[];
export const isActiveEnrolment = (status: EnrolmentStatus) => (ACTIVE_ENROLMENT_STATUSES as readonly string[]).includes(status);

/** Completed, withdrawn and cancelled enrolments never change again. Re-enrolling makes a new enrolment. */
export const isFinalEnrolment = (status: EnrolmentStatus) => status === "COMPLETED" || status === "WITHDRAWN" || status === "CANCELLED";

// --- Lifecycle (decided 2026-12-16) -----------------------------------------------

const OPEN = ["REGISTERED", "ENROLLED", "IN_PROGRESS"] as const satisfies readonly EnrolmentStatus[];

/**
 * Every status change staff can make. Each names where it may start, where it
 * ends, which programme statuses allow it, and whether a reason is required.
 */
export const ENROLMENT_ACTIONS = {
  /** A self-enrolment (M3.5) accepted by staff. Leads to IN_PROGRESS if the programme is under way (targetStatus). */
  confirm: { from: ["REGISTERED"], to: "ENROLLED", programme: ["PUBLISHED", "IN_PROGRESS"], reason: false },
  start: { from: ["ENROLLED"], to: "IN_PROGRESS", programme: ["IN_PROGRESS", "COMPLETED"], reason: false },
  complete: { from: ["IN_PROGRESS"], to: "COMPLETED", programme: ["IN_PROGRESS", "COMPLETED"], reason: false },
  /** The participant left. */
  withdraw: { from: OPEN, to: "WITHDRAWN", programme: null, reason: true },
  /** Staff decided, or the enrolment was a mistake. */
  cancel: { from: OPEN, to: "CANCELLED", programme: null, reason: true },
} as const satisfies Record<
  string,
  { from: readonly EnrolmentStatus[]; to: EnrolmentStatus; programme: readonly ProgrammeStatus[] | null; reason: boolean }
>;
export type EnrolmentAction = keyof typeof ENROLMENT_ACTIONS;

export const isEnrolmentAction = (value: unknown): value is EnrolmentAction =>
  typeof value === "string" && Object.hasOwn(ENROLMENT_ACTIONS, value);

/** The actions an enrolment in this status allows, in a sensible button order. */
export const actionsFor = (status: EnrolmentStatus): EnrolmentAction[] =>
  (Object.keys(ENROLMENT_ACTIONS) as EnrolmentAction[]).filter((a) => (ENROLMENT_ACTIONS[a].from as readonly string[]).includes(status));

/** Staff enrol people into programmes that are published or under way, not into drafts or finished ones. */
export const PROGRAMME_STATUSES_OPEN_FOR_ENROLMENT = ["PUBLISHED", "IN_PROGRESS"] as const satisfies readonly ProgrammeStatus[];
export const acceptsEnrolments = (status: ProgrammeStatus) => (PROGRAMME_STATUSES_OPEN_FOR_ENROLMENT as readonly string[]).includes(status);

/**
 * An enrolment joins the programme where it is: a programme already under way
 * starts its new enrolments as in progress too, like the ones it started with.
 * Self-enrolments (M3.5) start as REGISTERED instead and wait for staff.
 */
export const initialStaffStatus = (programme: ProgrammeStatus): EnrolmentStatus => (programme === "IN_PROGRESS" ? "IN_PROGRESS" : "ENROLLED");

/** Where an action leads for an enrolment in a programme with this status. */
export const targetStatus = (action: EnrolmentAction, programme: ProgrammeStatus): EnrolmentStatus =>
  action === "confirm" ? initialStaffStatus(programme) : ENROLMENT_ACTIONS[action].to;

/** "E-000001". Longer once an organisation passes 999,999. */
export const formatEnrolmentNumber = (value: number) => `E-${String(value).padStart(6, "0")}`;

export const reasonSchema = z
  .string({ error: "Give a reason" })
  .trim()
  .min(3, "Give a reason (at least 3 characters)")
  .max(500, "Use at most 500 characters")
  .refine((v) => !/[\p{Cc}\p{Cf}]/u.test(v), "Remove unsupported characters");

/** At most this many participants in one bulk enrolment. */
export const MAX_BULK_ENROLMENT = 100;

/** Ids come from URLs and forms: anything else can't name a record and never reaches a query. */
export const isRecordId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
