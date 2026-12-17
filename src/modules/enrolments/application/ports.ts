/**
 * Interfaces of the enrolments module; infrastructure/ implements them. Every
 * method takes the organisationId, and use cases pass the signed-in actor's.
 *
 * Lock order, shared with the programmes and imports modules: actor's user row →
 * programme row → participant rows (shared) → enrolment number counter →
 * enrolment row.
 */
import type { AuditRecorder, IdentityRepositories } from "@/modules/identity/server";
import type { ParticipantStatus } from "@/modules/participants";
import type { ProgrammeStatus } from "@/modules/programmes";
import type { EnrolmentSource, EnrolmentStatus } from "../domain/enrolment";

export type ProgrammeRef = { id: string; code: string; title: string; status: ProgrammeStatus; capacity: number | null };
export type ParticipantRef = { id: string; participantNumber: string; status: ParticipantStatus };
export type ParticipantName = ParticipantRef & { firstName: string; middleName: string | null; lastName: string };

export type Enrolment = {
  id: string;
  enrolmentNumber: string;
  participantId: string;
  programmeId: string;
  source: EnrolmentSource;
  status: EnrolmentStatus;
  registeredAt: Date;
  completedAt: Date | null;
  updatedAt: Date;
};

/** A row of a programme's enrolment list. */
export type ProgrammeEnrolment = Enrolment & { participant: ParticipantName };
/** A row of a participant's programme list. */
export type ParticipantEnrolment = Enrolment & { programme: Omit<ProgrammeRef, "capacity"> };

export type HistoryRow = {
  id: string;
  previousStatus: EnrolmentStatus | null;
  newStatus: EnrolmentStatus;
  reason: string | null;
  changedAt: Date;
  changedBy: { name: string | null; email: string } | null;
};

export type NewEnrolment = {
  participantId: string;
  programmeId: string;
  enrolmentNumber: string;
  source: EnrolmentSource;
  status: EnrolmentStatus;
  /** When source is IMPORT. */
  importBatchId?: string;
};

export interface EnrolmentRepository {
  /** Row-locks the programme: its status and its places can't change until the transaction ends. Transaction only. */
  lockProgramme(organisationId: string, programmeId: string): Promise<ProgrammeRef | null>;
  /** Places taken: enrolments that are neither withdrawn nor cancelled. */
  countActive(organisationId: string, programmeId: string): Promise<number>;
  /** Locks the participants against changes (shared, in id order) and returns those found. Transaction only. */
  lockParticipants(organisationId: string, ids: readonly string[]): Promise<ParticipantRef[]>;
  /** Which of these participants already hold an active enrolment in the programme. */
  activeParticipantIds(organisationId: string, programmeId: string, participantIds: readonly string[]): Promise<Set<string>>;
  /** The next number, from the organisation's counter. A rolled-back number was never given to anyone. Transaction only. */
  allocateNumber(organisationId: string): Promise<string>;

  /** Creates the enrolment and its first history row. */
  create(organisationId: string, enrolment: NewEnrolment, actorId: string): Promise<{ id: string }>;
  find(organisationId: string, id: string): Promise<Enrolment | null>;
  /** Row-locks the enrolment and returns it. Take the programme lock first. Transaction only. */
  lock(organisationId: string, id: string): Promise<Enrolment | null>;
  /** Changes the status and adds a history row. `completedAt` is set when moving to COMPLETED. */
  setStatus(
    organisationId: string,
    current: Pick<Enrolment, "id" | "status">,
    to: EnrolmentStatus,
    change: { actorId: string; reason: string | null; at: Date },
  ): Promise<void>;

  countForProgramme(organisationId: string, programmeId: string, statuses: readonly EnrolmentStatus[]): Promise<number>;
  /** By participant last name, then number. */
  listForProgramme(
    organisationId: string,
    programmeId: string,
    statuses: readonly EnrolmentStatus[],
    page: { skip: number; take: number },
  ): Promise<ProgrammeEnrolment[]>;
  /** Newest first. */
  listForParticipant(organisationId: string, participantId: string): Promise<ParticipantEnrolment[]>;
  programmeStatusCounts(organisationId: string, programmeId: string): Promise<Record<EnrolmentStatus, number>>;
  history(organisationId: string, enrolmentId: string): Promise<HistoryRow[]>;
  findProgramme(organisationId: string, programmeId: string): Promise<ProgrammeRef | null>;
  findParticipant(organisationId: string, participantId: string): Promise<ParticipantName | null>;
  statusCounts(organisationId: string): Promise<Record<EnrolmentStatus, number>>;
}

export type EnrolmentRepositories = {
  enrolments: EnrolmentRepository;
  /** To re-read the actor's status and permissions in the same transaction. */
  identity: Pick<IdentityRepositories, "users" | "roles">;
  audit: AuditRecorder;
};

export interface EnrolmentStore {
  readonly repositories: EnrolmentRepositories;
  transaction<T>(work: (repos: EnrolmentRepositories) => Promise<T>): Promise<T>;
}

export type EnrolmentDeps = { store: EnrolmentStore; now: () => Date };
