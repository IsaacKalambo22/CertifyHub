/**
 * Interfaces of the participants module; infrastructure/ implements them.
 * Every method takes the organisationId, and use cases pass the signed-in
 * actor's: a participant of another organisation is simply not found.
 */
import type { AuditRecorder, IdentityRepositories } from "@/modules/identity/server";
import type { DuplicateRule, Gender, ParticipantStatus, ParticipantValues } from "../domain/participant";

/** What everyone with `participants.read` may see. Holds no personal details. */
export type ParticipantSummary = {
  id: string;
  participantNumber: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  email: string | null;
  phone: string | null;
  status: ParticipantStatus;
  createdAt: Date;
  updatedAt: Date;
};

/** Only for `participants.update`. */
export type PersonalDetails = {
  gender: Gender | null;
  dateOfBirth: string | null;
  nationality: string | null;
  address: string | null;
};

export type ParticipantFilter = {
  query?: string;
  statuses?: readonly ParticipantStatus[];
  hasEmail?: boolean;
};

export type ParticipantRef = { id: string; participantNumber: string; status: ParticipantStatus };
export type ParticipantContact = ParticipantRef & { email: string | null };
export type PossibleDuplicate = ParticipantRef & { firstName: string; middleName: string | null; lastName: string; rules: DuplicateRule[] };

export interface ParticipantRepository {
  count(organisationId: string, filter: ParticipantFilter): Promise<number>;
  /** By last name, then first name. */
  list(organisationId: string, filter: ParticipantFilter, page: { skip: number; take: number }): Promise<ParticipantSummary[]>;
  find(organisationId: string, id: string): Promise<ParticipantSummary | null>;
  findPersonalDetails(organisationId: string, id: string): Promise<PersonalDetails | null>;
  /** Row-locks the record and returns all of it. Transaction only. */
  lock(organisationId: string, id: string): Promise<(ParticipantSummary & PersonalDetails) | null>;

  /**
   * Serialises changes to who is registered in the organisation, until the
   * transaction ends. Take it before checking for duplicates, so two people
   * can't register the same person at the same moment without a warning, and
   * before any participant row lock. Transaction only.
   */
  lockRegistry(organisationId: string): Promise<void>;
  /** The next number, from the organisation's own counter. A rolled-back number was never given to anyone. Transaction only. */
  allocateNumber(organisationId: string): Promise<string>;

  findByEmail(organisationId: string, email: string): Promise<ParticipantRef | null>;
  /** For imports: the participants with these (lower-case) emails, or these numbers. */
  findByEmails(organisationId: string, emails: readonly string[]): Promise<ParticipantContact[]>;
  findByNumbers(organisationId: string, numbers: readonly string[]): Promise<ParticipantContact[]>;
  /** Up to 10 records that match `values` by one of `rules`, archived ones included. */
  findPossibleDuplicates(
    organisationId: string,
    values: ParticipantValues,
    rules: readonly DuplicateRule[],
    excludeId?: string,
  ): Promise<PossibleDuplicate[]>;

  create(organisationId: string, participantNumber: string, values: ParticipantValues, actorId: string): Promise<{ id: string }>;
  /** Replaces the editable fields. The number and organisation never change. */
  update(organisationId: string, current: { id: string; participantNumber: string }, values: ParticipantValues, actorId: string): Promise<void>;
  setStatus(organisationId: string, id: string, status: ParticipantStatus, actorId: string): Promise<void>;

  statusCounts(organisationId: string): Promise<Record<ParticipantStatus, number>>;
  countCreatedSince(organisationId: string, since: Date): Promise<number>;
}

export type ParticipantRepositories = {
  participants: ParticipantRepository;
  /** To re-read the actor's status and permissions in the same transaction. */
  identity: Pick<IdentityRepositories, "users" | "roles">;
  audit: AuditRecorder;
};

export interface ParticipantStore {
  readonly repositories: ParticipantRepositories;
  transaction<T>(work: (repos: ParticipantRepositories) => Promise<T>): Promise<T>;
}

export type ParticipantDeps = { store: ParticipantStore; now: () => Date };
