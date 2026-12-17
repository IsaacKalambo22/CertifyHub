/**
 * Interfaces of the imports module; infrastructure/ implements them. Every
 * batch query takes the organisationId, and use cases pass the signed-in
 * actor's: a batch of another organisation is simply not found.
 *
 * Committing reuses the participant and enrolment repositories, in the import's
 * own transaction, so imported records follow the same rules and locks as
 * records entered by hand. Lock order: actor's user row → import batch row →
 * then the target's own order (participants: number_sequence → participant
 * row; enrolments: programme row → participant rows (shared) → enrolment
 * number counter).
 */
import type { Permission } from "@/lib/permissions";
import type { AuditRecorder, IdentityRepositories, ActorRef } from "@/modules/identity/server";
import type { EnrolmentRepository } from "@/modules/enrolments/server";
import type { ParticipantRepository } from "@/modules/participants/server";
import type { ImportFormat } from "../domain/limits";
import type {
  FieldDefinition,
  ImportStatus,
  ImportSummary,
  ImportType,
  RowAction,
  RowError,
  RowMatches,
  RowStatus,
} from "../domain/import";

/** A file as the request delivered it. */
export type UploadedFile = { name: string; type: string; size: number; bytes: Uint8Array };

/** The first sheet of an accepted file. */
export type ParsedFile = {
  format: ImportFormat;
  sha256: string;
  headers: string[];
  rows: Array<{ rowNumber: number; cells: string[] }>;
  date1904: boolean;
};

/** Batch-wide choices, stored with the batch. */
export type ImportOptions = {
  /** XLSX: the workbook's date system, for date cells. */
  date1904?: boolean;
  /** Why rows that resemble existing participants are still created (participant imports). */
  duplicateReason?: string;
};

export type ImportBatch = {
  id: string;
  type: ImportType;
  programmeId: string | null;
  fileName: string;
  fileSha256: string;
  fileSize: number;
  format: ImportFormat;
  rowCount: number;
  status: ImportStatus;
  options: ImportOptions;
  summary: ImportSummary | null;
  idempotencyKey: string | null;
  uploadedBy: { name: string | null; email: string } | null;
  confirmedBy: { name: string | null; email: string } | null;
  confirmedAt: Date | null;
  completedAt: Date | null;
  dataExpiresAt: Date;
  dataPurgedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ColumnMapping = { columnIndex: number; header: string; targetField: string | null };

export type ImportRow = {
  id: string;
  rowNumber: number;
  /** Null once the staged data has expired. */
  rawData: string[] | null;
  normalisedData: Record<string, unknown> | null;
  /** Null until the mapping is confirmed and the row is checked. */
  status: RowStatus | null;
  errors: RowError[];
  matches: RowMatches | null;
  action: RowAction | null;
  targetEntityId: string | null;
};

export type NewBatch = {
  type: ImportType;
  programmeId: string | null;
  fileName: string;
  fileSha256: string;
  fileSize: number;
  format: ImportFormat;
  options: ImportOptions;
  dataExpiresAt: Date;
};

/** A row's checked state, written after (re)mapping. */
export type RowVerdict = {
  rowNumber: number;
  status: Extract<RowStatus, "VALID" | "INVALID" | "DUPLICATE" | "UNMATCHED">;
  errors: RowError[];
  normalisedData: Record<string, unknown> | null;
  matches: RowMatches | null;
};

/** A processed row. A note (e.g. why it was skipped) goes in `errors`. */
export type RowOutcome = { id: string; status: Extract<RowStatus, "COMMITTED" | "SKIPPED" | "FAILED">; errors: RowError[]; targetEntityId: string | null };

export type BatchListItem = Pick<ImportBatch, "id" | "type" | "fileName" | "format" | "rowCount" | "status" | "summary" | "uploadedBy" | "createdAt"> & {
  programme: { id: string; code: string } | null;
};

export interface ImportRepository {
  create(organisationId: string, batch: NewBatch, mapping: ColumnMapping[], rows: ParsedFile["rows"], actorId: string): Promise<{ id: string }>;
  find(organisationId: string, id: string): Promise<ImportBatch | null>;
  /** Row-locks the batch. Transaction only. */
  lock(organisationId: string, id: string): Promise<ImportBatch | null>;
  /** Moves the batch on, only from `from`; false when its status had already changed. */
  setStatus(organisationId: string, id: string, from: readonly ImportStatus[], to: ImportStatus, extra?: BatchUpdate): Promise<boolean>;
  /** Earlier batches of the same file, newest first: a warning, not a block. */
  findSameFile(organisationId: string, sha256: string, excludeId: string): Promise<Array<{ id: string; createdAt: Date; status: ImportStatus }>>;
  count(organisationId: string, types: readonly ImportType[]): Promise<number>;
  list(organisationId: string, types: readonly ImportType[], page: { skip: number; take: number }): Promise<BatchListItem[]>;

  mapping(batchId: string): Promise<ColumnMapping[]>;
  replaceMapping(batchId: string, mapping: ColumnMapping[]): Promise<void>;

  /** Every row's cells, in file order: for (re)validation. */
  rawRows(batchId: string): Promise<Array<{ id: string; rowNumber: number; rawData: string[] | null }>>;
  saveVerdicts(batchId: string, verdicts: readonly RowVerdict[]): Promise<void>;
  rowCounts(batchId: string): Promise<Record<RowStatus | "UNCHECKED", number>>;
  countRows(batchId: string, statuses: readonly RowStatus[] | null): Promise<number>;
  listRows(batchId: string, statuses: readonly RowStatus[] | null, page: { skip: number; take: number }): Promise<ImportRow[]>;
  /** Only DUPLICATE rows change; returns how many did. */
  setActions(batchId: string, actions: ReadonlyArray<{ rowId: string; action: RowAction }>): Promise<number>;
  /** Rows still to process (VALID or DUPLICATE, not processed yet), in file order. */
  pendingRows(batchId: string, take: number): Promise<ImportRow[]>;
  saveOutcomes(batchId: string, outcomes: readonly RowOutcome[], at: Date): Promise<void>;
  /** Clears cell values of batches whose staged data expired; returns how many batches. */
  purgeExpired(now: Date): Promise<number>;
}

export type BatchUpdate = {
  options?: ImportOptions;
  summary?: ImportSummary;
  idempotencyKey?: string;
  confirmedById?: string;
  confirmedAt?: Date;
  completedAt?: Date;
};

export type ImportRepositories = {
  imports: ImportRepository;
  participants: ParticipantRepository;
  enrolments: EnrolmentRepository;
  /** To re-read the actor's status and permissions in the same transaction. */
  identity: Pick<IdentityRepositories, "users" | "roles">;
  audit: AuditRecorder;
};

export interface ImportStore {
  readonly repositories: ImportRepositories;
  /** `timeoutMs` for the long chunks of a run; the default otherwise. */
  transaction<T>(work: (repos: ImportRepositories) => Promise<T>, options?: { timeoutMs?: number }): Promise<T>;
}

export type ImportDeps = {
  store: ImportStore;
  now: () => Date;
  readFile: (file: UploadedFile) => ParsedFile;
};

// --- Import types (ADR-007): each plugs its fields, checks and commit into the engine ---------

export type ValidateContext = {
  organisationId: string;
  /** YYYY-MM-DD. */
  today: string;
  /** XLSX files only: how date cells count days. */
  xlsx: { date1904: boolean } | null;
  programmeId: string | null;
};

export type CommitContext = {
  actor: ActorRef;
  permissions: ReadonlySet<string>;
  batch: ImportBatch;
  ip: string | null;
};

export interface ImportDefinition {
  type: ImportType;
  fields: readonly FieldDefinition[];
  /** At least one of these must be mapped (on top of each field's own `required`). */
  requireOneOf?: readonly string[];
  /** Needed to upload, review, run and view batches of this type. */
  permissions: readonly Permission[];
  /** Checks and matches every row. Reads only: nothing official changes. */
  validate(r: ImportRepositories, ctx: ValidateContext, rows: ReadonlyArray<{ rowNumber: number; values: Record<string, string> }>): Promise<RowVerdict[]>;
  /** Commits rows inside the caller's transaction, checking each again under the target's locks. */
  commit(r: ImportRepositories, ctx: CommitContext, rows: readonly ImportRow[]): Promise<RowOutcome[]>;
}
