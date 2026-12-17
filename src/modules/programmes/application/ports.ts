/**
 * Interfaces of the programmes module; infrastructure/ implements them.
 * Every method takes the organisationId, and use cases pass the signed-in
 * actor's: a programme of another organisation is simply not found.
 */
import type { AuditRecorder, IdentityRepositories } from "@/modules/identity/server";
import type { ProgrammeStatus, ProgrammeValues } from "../domain/programme";

export type Programme = ProgrammeValues & {
  id: string;
  status: ProgrammeStatus;
  /** Set when the programme was completed. YYYY-MM-DD. */
  completionDate: string | null;
  createdAt: Date;
  updatedAt: Date;
};

/** A row of the programme list. */
export type ProgrammeSummary = Pick<
  Programme,
  "id" | "code" | "title" | "provider" | "startDate" | "endDate" | "deliveryMode" | "selfEnrolmentEnabled" | "status" | "updatedAt"
>;

export type ProgrammeFilter = {
  /** Matches code or title, ignoring case. */
  query?: string;
  statuses?: readonly ProgrammeStatus[];
};

export interface ProgrammeRepository {
  count(organisationId: string, filter: ProgrammeFilter): Promise<number>;
  /** Newest start date first; programmes without one first of all (usually drafts). */
  list(organisationId: string, filter: ProgrammeFilter, page: { skip: number; take: number }): Promise<ProgrammeSummary[]>;
  find(organisationId: string, id: string): Promise<Programme | null>;
  /** Row-locks the programme and returns it. Transaction only. */
  lock(organisationId: string, id: string): Promise<Programme | null>;

  /**
   * Serialises changes to the organisation's programme codes until the
   * transaction ends, so two people can't take the same code at once. Take
   * it after the actor's row and before any programme row. Transaction only.
   */
  lockCodes(organisationId: string): Promise<void>;
  /** The programme using this code (already upper-case), if any. */
  findIdByCode(organisationId: string, code: string): Promise<string | null>;

  /** Creates the programme and its grading, as a DRAFT. */
  create(organisationId: string, values: ProgrammeValues, actorId: string): Promise<{ id: string }>;
  /** Replaces the editable details and the grading. */
  update(organisationId: string, id: string, values: ProgrammeValues, actorId: string): Promise<void>;
  /** `completionDate` only when completing. */
  setStatus(organisationId: string, id: string, status: ProgrammeStatus, actorId: string, completionDate?: string): Promise<void>;
  /** Enrolments of any status. A programme with enrolments is never deleted. */
  countEnrolments(organisationId: string, id: string): Promise<number>;
  /**
   * Moves the programme's ENROLLED enrolments to IN_PROGRESS, with a history
   * row each, and returns how many. Call it with the programme locked.
   */
  startEnrolments(organisationId: string, id: string, actorId: string): Promise<number>;
  /** Removes the programme and its grading. Callers check the status first. */
  delete(organisationId: string, id: string): Promise<void>;

  statusCounts(organisationId: string): Promise<Record<ProgrammeStatus, number>>;
  /** Published programmes whose start date is on or before `today` (YYYY-MM-DD): due to be started. */
  countDueToStart(organisationId: string, today: string): Promise<number>;
}

export type ProgrammeRepositories = {
  programmes: ProgrammeRepository;
  /** To re-read the actor's status and permissions in the same transaction. */
  identity: Pick<IdentityRepositories, "users" | "roles">;
  audit: AuditRecorder;
};

export interface ProgrammeStore {
  readonly repositories: ProgrammeRepositories;
  transaction<T>(work: (repos: ProgrammeRepositories) => Promise<T>): Promise<T>;
}

export type ProgrammeDeps = { store: ProgrammeStore; now: () => Date };
