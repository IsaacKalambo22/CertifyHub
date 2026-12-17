import { ForbiddenError } from "@/lib/errors";
import { acceptsEnrolments } from "@/modules/enrolments";
import { authoriseActor, type ActorRef, type RequestContext } from "@/modules/identity/server";
import { overrideReasonSchema } from "@/modules/participants";
import {
  actionsForMatch,
  dataExpiryFor,
  finalStatus,
  isCancellable,
  isIdempotencyKey,
  isImportType,
  isMappable,
  isRecordId,
  isRowAction,
  mappedValues,
  mappingProblems,
  sanitiseFileName,
  suggestMapping,
  type ImportStatus,
  type ImportSummary,
  type MappingProblem,
  type RowAction,
} from "../domain/import";
import { CHUNK_SIZE, FileRejectedError, type FileProblem } from "../domain/limits";
import { definitionFor } from "./definitions";
import type { ImportBatch, ImportDefinition, ImportDeps, ImportRepositories, ImportRow, RowOutcome, UploadedFile } from "./ports";

type Context = Pick<RequestContext, "ip">;

/** Checking or committing up to 1,000 rows takes longer than an ordinary form. */
const LONG_TRANSACTION_MS = 60_000;
/** A run that hasn't moved for this long was interrupted (the server stopped mid-way) and may be resumed. */
export const STALE_RUN_MS = 2 * 60_000;

/** The actor holds every permission the import type needs. */
async function authoriseFor(r: Pick<ImportRepositories, "identity">, actor: ActorRef, definition: ImportDefinition, lock = true) {
  const [first, ...rest] = definition.permissions;
  const permissions = await authoriseActor(r.identity, actor, first, { lock });
  for (const needed of rest) if (!permissions.has(needed)) throw new ForbiddenError(needed);
  return permissions;
}

const auditBase = (actor: ActorRef, batchId: string, ctx: Context) => ({
  organisationId: actor.organisationId,
  actorId: actor.userId,
  entityType: "ImportBatch" as const,
  entityId: batchId,
  ip: ctx.ip,
});

/** Locks the batch and checks the actor may work on its type. */
async function lockBatch(r: ImportRepositories, actor: ActorRef, id: string) {
  const peek = isRecordId(id) ? await r.imports.find(actor.organisationId, id) : null;
  if (!peek) return null;
  const definition = definitionFor(peek.type);
  const permissions = await authoriseFor(r, actor, definition);
  const batch = await r.imports.lock(actor.organisationId, id);
  return batch && { batch, definition, permissions };
}

// --- Upload --------------------------------------------------------------------------------

export type UploadResult =
  | { status: "uploaded"; id: string }
  | { status: "rejected"; problem: FileProblem }
  | { status: "invalid_type" }
  | { status: "programme_not_found" }
  | { status: "programme_closed" };

/**
 * Checks and reads the file, then stages its rows. The file itself is not
 * kept: only its name, size and SHA-256. Columns are matched to fields from
 * the headers, for staff to confirm.
 */
export async function uploadImport(
  deps: ImportDeps,
  actor: ActorRef,
  input: { type: string; programmeId?: string; file: UploadedFile | null },
  ctx: Context,
): Promise<UploadResult> {
  if (!isImportType(input.type)) return { status: "invalid_type" };
  const definition = definitionFor(input.type);
  // Before reading the file, so someone without access can't make the server parse anything.
  await authoriseFor(deps.store.repositories, actor, definition, false);
  if (!input.file) return { status: "rejected", problem: "missing" };

  let parsed;
  try {
    parsed = deps.readFile(input.file);
  } catch (error) {
    if (error instanceof FileRejectedError) return { status: "rejected", problem: error.problem };
    throw error;
  }

  return deps.store.transaction(async (r): Promise<UploadResult> => {
    await authoriseFor(r, actor, definition);
    let programmeId: string | null = null;
    if (definition.type === "ENROLMENTS") {
      const programme = isRecordId(input.programmeId) ? await r.enrolments.findProgramme(actor.organisationId, input.programmeId) : null;
      if (!programme) return { status: "programme_not_found" };
      if (!acceptsEnrolments(programme.status)) return { status: "programme_closed" };
      programmeId = programme.id;
    }
    const suggested = suggestMapping(parsed.headers, definition.fields);
    const { id } = await r.imports.create(
      actor.organisationId,
      {
        type: definition.type,
        programmeId,
        fileName: sanitiseFileName(input.file!.name),
        fileSha256: parsed.sha256,
        fileSize: input.file!.size,
        format: parsed.format,
        options: parsed.format === "XLSX" ? { date1904: parsed.date1904 } : {},
        dataExpiresAt: dataExpiryFor(deps.now()),
      },
      parsed.headers.map((header, columnIndex) => ({ columnIndex, header, targetField: suggested[columnIndex] })),
      parsed.rows,
      actor.userId,
    );
    await r.audit.record({
      ...auditBase(actor, id, ctx),
      action: "import.created",
      metadata: { type: definition.type, format: parsed.format, rowCount: parsed.rows.length, ...(programmeId && { programmeId }) },
      after: { fileName: sanitiseFileName(input.file!.name) },
    });
    return { status: "uploaded", id };
  });
}

// --- Mapping and checking ------------------------------------------------------------------

export type MappingResult =
  | { status: "checked" }
  | { status: "not_found" }
  | { status: "not_allowed"; current: ImportStatus }
  | { status: "invalid"; problems: MappingProblem[] }
  | { status: "expired" };

/**
 * Saves which column feeds which field, then checks every row against it.
 * Nothing official changes. Choosing the mapping again checks the rows again
 * and resets the decisions on duplicates.
 */
export async function saveMapping(
  deps: ImportDeps,
  actor: ActorRef,
  input: { id: string; mapping: ReadonlyArray<string | null> },
): Promise<MappingResult> {
  return deps.store.transaction(
    async (r): Promise<MappingResult> => {
      const locked = await lockBatch(r, actor, input.id);
      if (!locked) return { status: "not_found" };
      const { batch, definition } = locked;
      if (!isMappable(batch.status)) return { status: "not_allowed", current: batch.status };
      if (batch.dataPurgedAt) return { status: "expired" };

      const columns = await r.imports.mapping(batch.id);
      const mapping = columns.map((_, i) => input.mapping[i] || null);
      const problems = mappingProblems(mapping, definition.fields, definition.requireOneOf);
      if (problems.length > 0) return { status: "invalid", problems };

      await r.imports.replaceMapping(batch.id, columns.map((c, i) => ({ ...c, targetField: mapping[i] })));
      const rows = await r.imports.rawRows(batch.id);
      const verdicts = await definition.validate(
        r,
        {
          organisationId: actor.organisationId,
          today: deps.now().toISOString().slice(0, 10),
          xlsx: batch.format === "XLSX" ? { date1904: batch.options.date1904 === true } : null,
          programmeId: batch.programmeId,
        },
        rows.map((row) => ({ rowNumber: row.rowNumber, values: mappedValues(row.rawData ?? [], mapping) })),
      );
      await r.imports.saveVerdicts(batch.id, verdicts);
      await r.imports.setStatus(actor.organisationId, batch.id, [batch.status], "AWAITING_REVIEW", { options: { ...batch.options, duplicateReason: undefined } });
      return { status: "checked" };
    },
    { timeoutMs: LONG_TRANSACTION_MS },
  );
}

export type RowActionsResult =
  | { status: "saved"; changed: number }
  | { status: "not_found" }
  | { status: "not_allowed"; current: ImportStatus }
  | { status: "invalid" };

/** Staff's decisions on duplicate rows. Updating existing participants needs `participants.update`. */
export async function setRowActions(
  deps: ImportDeps,
  actor: ActorRef,
  input: { id: string; actions: ReadonlyArray<{ rowId: string; action: string }> },
): Promise<RowActionsResult> {
  return deps.store.transaction(async (r): Promise<RowActionsResult> => {
    const locked = await lockBatch(r, actor, input.id);
    if (!locked) return { status: "not_found" };
    const { batch, permissions } = locked;
    if (batch.status !== "AWAITING_REVIEW") return { status: "not_allowed", current: batch.status };

    const duplicates = new Map((await r.imports.listRows(batch.id, ["DUPLICATE"], { skip: 0, take: batch.rowCount })).map((row) => [row.id, row]));
    const actions: Array<{ rowId: string; action: RowAction }> = [];
    for (const { rowId, action } of input.actions) {
      const row = duplicates.get(rowId);
      if (!row?.matches || !isRowAction(action) || !actionsForMatch(row.matches.kind).includes(action)) return { status: "invalid" };
      if (action === "UPDATE" && !permissions.has("participants.update")) throw new ForbiddenError("participants.update");
      actions.push({ rowId, action });
    }
    return { status: "saved", changed: await r.imports.setActions(batch.id, actions) };
  });
}

export type ReadyResult =
  | { status: "ready" }
  | { status: "not_found" }
  | { status: "not_allowed"; current: ImportStatus }
  | { status: "nothing_to_import" }
  | { status: "reason_required"; error: string }
  | { status: "programme_closed" };

/**
 * Ends the review: the decisions are fixed and the batch can be run.
 * Creating rows that resemble existing participants needs a reason, given
 * once for the batch and recorded with each of them.
 */
export async function markImportReady(
  deps: ImportDeps,
  actor: ActorRef,
  input: { id: string; duplicateReason?: string },
): Promise<ReadyResult> {
  return deps.store.transaction(async (r): Promise<ReadyResult> => {
    const locked = await lockBatch(r, actor, input.id);
    if (!locked) return { status: "not_found" };
    const { batch, permissions } = locked;
    if (batch.status !== "AWAITING_REVIEW") return { status: "not_allowed", current: batch.status };

    const duplicates = await r.imports.listRows(batch.id, ["DUPLICATE"], { skip: 0, take: batch.rowCount });
    const creating = duplicates.filter((row) => row.action === "CREATE");
    const updating = duplicates.filter((row) => row.action === "UPDATE");
    const valid = await r.imports.countRows(batch.id, ["VALID"]);
    if (valid + creating.length + updating.length === 0) return { status: "nothing_to_import" };
    if (updating.length > 0 && !permissions.has("participants.update")) throw new ForbiddenError("participants.update");

    let duplicateReason: string | undefined;
    if (creating.length > 0) {
      const reason = overrideReasonSchema.safeParse(input.duplicateReason ?? "");
      if (!reason.success) return { status: "reason_required", error: reason.error.issues[0].message };
      duplicateReason = reason.data;
    }
    if (batch.type === "ENROLMENTS") {
      const programme = batch.programmeId ? await r.enrolments.findProgramme(actor.organisationId, batch.programmeId) : null;
      if (!programme || !acceptsEnrolments(programme.status)) return { status: "programme_closed" };
    }
    await r.imports.setStatus(actor.organisationId, batch.id, ["AWAITING_REVIEW"], "READY", { options: { ...batch.options, duplicateReason } });
    return { status: "ready" };
  });
}

export type ReopenResult = { status: "reopened" } | { status: "not_found" } | { status: "not_allowed"; current: ImportStatus };

/** Back from READY to review, to change decisions. */
export async function reopenImportReview(deps: ImportDeps, actor: ActorRef, input: { id: string }): Promise<ReopenResult> {
  return deps.store.transaction(async (r): Promise<ReopenResult> => {
    const locked = await lockBatch(r, actor, input.id);
    if (!locked) return { status: "not_found" };
    if (locked.batch.status !== "READY") return { status: "not_allowed", current: locked.batch.status };
    await r.imports.setStatus(actor.organisationId, locked.batch.id, ["READY"], "AWAITING_REVIEW");
    return { status: "reopened" };
  });
}

export type CancelResult = { status: "cancelled" } | { status: "not_found" } | { status: "not_allowed"; current: ImportStatus };

/** Abandons a batch before it runs. Its rows stay, as a record of what was uploaded, until they expire. */
export async function cancelImport(deps: ImportDeps, actor: ActorRef, input: { id: string }, ctx: Context): Promise<CancelResult> {
  return deps.store.transaction(async (r): Promise<CancelResult> => {
    const locked = await lockBatch(r, actor, input.id);
    if (!locked) return { status: "not_found" };
    const { batch } = locked;
    if (!isCancellable(batch.status)) return { status: "not_allowed", current: batch.status };
    await r.imports.setStatus(actor.organisationId, batch.id, [batch.status], "CANCELLED");
    await r.audit.record({ ...auditBase(actor, batch.id, ctx), action: "import.cancelled", metadata: { from: batch.status } });
    return { status: "cancelled" };
  });
}

// --- Running -------------------------------------------------------------------------------

export type RunResult =
  | { status: "finished"; outcome: ImportStatus; summary: ImportSummary }
  /** The same confirmation again (a double submit, a retry): nothing ran twice. */
  | { status: "already_run"; outcome: ImportStatus; summary: ImportSummary | null }
  | { status: "in_progress" }
  | { status: "not_found" }
  | { status: "not_allowed"; current: ImportStatus }
  | { status: "invalid_key" };

/**
 * Commits a READY batch, CHUNK_SIZE rows per transaction. Each row is checked
 * again under the target's locks and ends COMMITTED, SKIPPED or FAILED with a
 * reason; one row failing never undoes the others. `idempotencyKey` comes from
 * the confirming form: the same key again reports the first run instead of
 * starting another. A run interrupted by a server stop (no progress for
 * STALE_RUN_MS) is resumed by confirming again, and carries on with the rows
 * not yet processed.
 */
export async function runImport(
  deps: ImportDeps,
  actor: ActorRef,
  input: { id: string; idempotencyKey: string },
  ctx: Context,
): Promise<RunResult> {
  if (!isIdempotencyKey(input.idempotencyKey)) return { status: "invalid_key" };

  const claim = await deps.store.transaction(async (r) => {
    const locked = await lockBatch(r, actor, input.id);
    if (!locked) return { status: "not_found" as const };
    const { batch } = locked;
    if (batch.idempotencyKey === input.idempotencyKey && batch.status !== "PROCESSING") {
      return { status: "already_run" as const, outcome: batch.status, summary: batch.summary };
    }
    if (batch.status === "PROCESSING") {
      const stale = deps.now().getTime() - batch.updatedAt.getTime() > STALE_RUN_MS;
      if (!stale) return { status: "in_progress" as const };
      await r.imports.setStatus(actor.organisationId, batch.id, ["PROCESSING"], "PROCESSING"); // touch: this request takes over
      return { status: "claimed" as const, batch };
    }
    if (batch.status !== "READY") return { status: "not_allowed" as const, current: batch.status };
    const now = deps.now();
    await r.imports.setStatus(actor.organisationId, batch.id, ["READY"], "PROCESSING", {
      idempotencyKey: input.idempotencyKey,
      confirmedById: actor.userId,
      confirmedAt: now,
    });
    await r.audit.record({ ...auditBase(actor, batch.id, ctx), action: "import.confirmed", metadata: { type: batch.type } });
    return { status: "claimed" as const, batch: { ...batch, status: "PROCESSING" as const } };
  });
  if (claim.status !== "claimed") return claim;

  const batch: ImportBatch = claim.batch;
  const definition = definitionFor(batch.type);
  for (;;) {
    const done = await processChunk(deps, actor, batch, definition, ctx);
    if (done) break;
  }

  return deps.store.transaction(async (r): Promise<RunResult> => {
    await authoriseFor(r, actor, definition);
    const counts = await r.imports.rowCounts(batch.id);
    const summary: ImportSummary = {
      committed: counts.COMMITTED,
      skipped: counts.SKIPPED,
      failed: counts.FAILED,
      rejected: counts.INVALID + counts.UNMATCHED,
    };
    const outcome = finalStatus(summary);
    const moved = await r.imports.setStatus(actor.organisationId, batch.id, ["PROCESSING"], outcome, { summary, completedAt: deps.now() });
    if (!moved) {
      const current = await r.imports.find(actor.organisationId, batch.id);
      return { status: "already_run", outcome: current?.status ?? outcome, summary: current?.summary ?? summary };
    }
    await r.audit.record({ ...auditBase(actor, batch.id, ctx), action: "import.completed", metadata: { status: outcome, ...summary } });
    return { status: "finished", outcome, summary };
  });
}

/** One chunk in its own transaction. True when no rows were left. */
async function processChunk(deps: ImportDeps, actor: ActorRef, batch: ImportBatch, definition: ImportDefinition, ctx: Context): Promise<boolean> {
  let pending: ImportRow[] = [];
  try {
    return await deps.store.transaction(
      async (r) => {
        const permissions = await authoriseFor(r, actor, definition);
        const current = await r.imports.lock(actor.organisationId, batch.id);
        if (current?.status !== "PROCESSING") return true;
        pending = await r.imports.pendingRows(batch.id, CHUNK_SIZE);
        if (pending.length === 0) return true;
        const outcomes = await definition.commit(r, { actor, permissions, batch: current, ip: ctx.ip }, pending);
        await r.imports.saveOutcomes(batch.id, outcomes, deps.now());
        await r.imports.setStatus(actor.organisationId, batch.id, ["PROCESSING"], "PROCESSING"); // progress, for STALE_RUN_MS
        return false;
      },
      { timeoutMs: LONG_TRANSACTION_MS },
    );
  } catch (error) {
    // Permission lost mid-run: stop, leaving the rest for someone allowed to resume.
    if (error instanceof ForbiddenError || pending.length === 0) throw error;
    // Anything else rolled the chunk back: its rows are marked failed, so the run moves on and the report says which.
    console.error("Import chunk failed", { batchId: batch.id, error });
    const failed: RowOutcome[] = pending.map((row) => ({
      id: row.id,
      status: "FAILED",
      errors: [{ field: null, message: "Could not be saved; try these rows again in a new import" }],
      targetEntityId: null,
    }));
    await deps.store.transaction((r) => r.imports.saveOutcomes(batch.id, failed, deps.now()));
    return false;
  }
}

// --- Retention -----------------------------------------------------------------------------

/** Clears the cell values of batches past their expiry (STAGED_DATA_DAYS). Statuses, errors and totals stay. */
export async function purgeExpiredImportData(deps: ImportDeps): Promise<number> {
  return deps.store.repositories.imports.purgeExpired(deps.now());
}
