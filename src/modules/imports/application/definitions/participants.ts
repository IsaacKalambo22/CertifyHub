import { overrideReasonSchema, PARTICIPANT_FIELDS, rulesAffectedBy, type ParticipantField, type ParticipantValues } from "@/modules/participants";
import { IMPORT_PERMISSIONS, type RowError, type RowMatches } from "../../domain/import";
import { parseParticipantRow, PARTICIPANT_IMPORT_FIELDS } from "../../domain/participant-rows";
import type { CommitContext, ImportDefinition, ImportRepositories, ImportRow, RowOutcome, RowVerdict } from "../ports";

/** What a checked participant row stores: the values, and which fields the file gave (an update changes only those). */
type Staged = { values: ParticipantValues; provided: ParticipantField[] };

const note = (message: string, field: string | null = null): RowError[] => [{ field, message }];
const numbers = (list: Array<{ participantNumber: string }>) => list.map((m) => m.participantNumber).join(", ");

/**
 * Participant imports. A row whose email belongs to an existing participant is
 * a DUPLICATE that staff skip or use to update that record; a row that
 * resembles existing participants (name and birth date, or last name and
 * phone) is a DUPLICATE that staff skip or create anyway, with one reason for
 * the batch. Nothing is merged or overwritten without that choice (BR-017).
 * Imported participants get no login account and no email.
 */
export const participantImport: ImportDefinition = {
  type: "PARTICIPANTS",
  fields: PARTICIPANT_IMPORT_FIELDS,
  permissions: IMPORT_PERMISSIONS.PARTICIPANTS,

  async validate(r, ctx, rows) {
    const parsed = rows.map((row) => ({ row, result: parseParticipantRow(row.values, ctx.today, ctx.xlsx) }));
    const emails = parsed.flatMap(({ result }) => (result.ok && result.values.email ? [result.values.email] : []));
    const existing = new Map((await r.participants.findByEmails(ctx.organisationId, [...new Set(emails)])).map((p) => [p.email!, p]));
    const firstRowWithEmail = new Map<string, number>();

    const verdicts: RowVerdict[] = [];
    for (const { row, result } of parsed) {
      const base = { rowNumber: row.rowNumber, errors: [] as RowError[], normalisedData: null, matches: null };
      if (!result.ok) {
        verdicts.push({ ...base, status: "INVALID", errors: result.errors });
        continue;
      }
      const values = result.values;
      const staged: Staged = { values, provided: PARTICIPANT_FIELDS.filter((f) => row.values[f] !== undefined) };
      if (values.email) {
        const earlier = firstRowWithEmail.get(values.email);
        if (earlier !== undefined) {
          verdicts.push({ ...base, status: "INVALID", errors: note(`Same email as row ${earlier}`, "email") });
          continue;
        }
        firstRowWithEmail.set(values.email, row.rowNumber);
        const owner = existing.get(values.email);
        if (owner) {
          const matches: RowMatches = { kind: "EMAIL", participants: [{ id: owner.id, participantNumber: owner.participantNumber, rules: ["EMAIL"] }] };
          verdicts.push({ ...base, status: "DUPLICATE", normalisedData: staged, matches });
          continue;
        }
      }
      const similar = await r.participants.findPossibleDuplicates(ctx.organisationId, values, rulesAffectedBy(PARTICIPANT_FIELDS));
      if (similar.length > 0) {
        const matches: RowMatches = {
          kind: "POSSIBLE",
          participants: similar.map((m) => ({ id: m.id, participantNumber: m.participantNumber, rules: m.rules })),
        };
        verdicts.push({ ...base, status: "DUPLICATE", normalisedData: staged, matches });
        continue;
      }
      verdicts.push({ ...base, status: "VALID", normalisedData: staged });
    }
    return verdicts;
  },

  async commit(r, ctx, rows) {
    // Serialises registrations, as for a participant entered by hand: the checks below stay true until commit.
    await r.participants.lockRegistry(ctx.actor.organisationId);
    const outcomes: RowOutcome[] = [];
    for (const row of rows) outcomes.push(await commitRow(r, ctx, row));
    return outcomes;
  },
};

async function commitRow(r: ImportRepositories, ctx: CommitContext, row: ImportRow): Promise<RowOutcome> {
  const done = (status: RowOutcome["status"], errors: RowError[] = [], targetEntityId: string | null = null): RowOutcome => ({
    id: row.id,
    status,
    errors,
    targetEntityId,
  });
  const staged = row.normalisedData as Staged | null;
  if (!staged) return done("FAILED", note("The row's data has expired"));
  const kind = row.matches?.kind;

  if (row.status === "DUPLICATE" && (row.action ?? "SKIP") === "SKIP") return done("SKIPPED", note("Skipped at review"));
  if (row.status === "DUPLICATE" && kind === "EMAIL" && row.action === "UPDATE") return updateExisting(r, ctx, row, staged, done);
  if (row.status === "DUPLICATE" && !(kind === "POSSIBLE" && row.action === "CREATE")) return done("SKIPPED", note("Skipped at review"));

  const { organisationId } = ctx.actor;
  const values = staged.values;
  if (values.email) {
    const owner = await r.participants.findByEmail(organisationId, values.email);
    if (owner) return done("FAILED", note(`This email now belongs to ${owner.participantNumber}`, "email"));
  }
  const similar = await r.participants.findPossibleDuplicates(organisationId, values, rulesAffectedBy(PARTICIPANT_FIELDS));
  const acknowledged = new Set(row.matches?.kind === "POSSIBLE" ? row.matches.participants.map((p) => p.id) : []);
  const unseen = similar.filter((m) => !acknowledged.has(m.id));
  if (unseen.length > 0) return done("FAILED", note(`Resembles ${numbers(unseen)}, which wasn't shown at review`));

  let reason: string | null = null;
  if (similar.length > 0) {
    const parsed = overrideReasonSchema.safeParse(ctx.batch.options.duplicateReason ?? "");
    if (!parsed.success) return done("FAILED", note("No reason was given for creating possible duplicates"));
    reason = parsed.data;
  }

  const participantNumber = await r.participants.allocateNumber(organisationId);
  const { id } = await r.participants.create(organisationId, participantNumber, values, ctx.actor.userId);
  const base = auditBase(ctx, id);
  await r.audit.record({ ...base, action: "participant.created", metadata: { participantNumber, importBatchId: ctx.batch.id } });
  if (reason !== null) {
    await r.audit.record({
      ...base,
      action: "participant.duplicate_overridden",
      metadata: { matches: similar.map((m) => ({ participantId: m.id, rules: m.rules })) },
      after: { reason },
    });
  }
  return done("COMMITTED", [], id);
}

/** Changes only the fields the file gave a value for. The email (the match) and the number never change. */
async function updateExisting(
  r: ImportRepositories,
  ctx: CommitContext,
  row: ImportRow,
  staged: Staged,
  done: (status: RowOutcome["status"], errors?: RowError[], target?: string | null) => RowOutcome,
): Promise<RowOutcome> {
  if (!ctx.permissions.has("participants.update")) return done("FAILED", note("Updating participants needs permission to edit them"));
  const { organisationId } = ctx.actor;
  const targetId = row.matches?.participants[0]?.id;
  const current = targetId ? await r.participants.lock(organisationId, targetId) : null;
  if (!current) return done("FAILED", note("The matching participant no longer exists"));
  if (current.status === "ARCHIVED") return done("FAILED", note(`${current.participantNumber} is archived`));
  if (current.email !== staged.values.email) return done("FAILED", note(`${current.participantNumber}'s email changed since review`, "email"));

  const next: ParticipantValues = { ...current };
  for (const field of staged.provided) if (field !== "email") (next as Record<string, unknown>)[field] = staged.values[field];
  const fields = PARTICIPANT_FIELDS.filter((f) => current[f] !== next[f]);
  if (fields.length === 0) return done("SKIPPED", note(`${current.participantNumber} already has these details`), current.id);

  const rules = rulesAffectedBy(fields);
  const similar = rules.length > 0 ? await r.participants.findPossibleDuplicates(organisationId, next, rules, current.id) : [];
  if (similar.length > 0) return done("FAILED", note(`The new details resemble ${numbers(similar)}; edit ${current.participantNumber} by hand`));

  await r.participants.update(organisationId, current, next, ctx.actor.userId);
  const only = (source: ParticipantValues) => Object.fromEntries(fields.map((f) => [f, source[f]])) as Partial<ParticipantValues>;
  await r.audit.record({
    ...auditBase(ctx, current.id),
    action: "participant.updated",
    metadata: { fields, importBatchId: ctx.batch.id },
    before: only(current),
    after: only(next),
  });
  return done("COMMITTED", [], current.id);
}

const auditBase = (ctx: CommitContext, entityId: string) => ({
  organisationId: ctx.actor.organisationId,
  actorId: ctx.actor.userId,
  entityType: "Participant" as const,
  entityId,
  ip: ctx.ip,
});
