import { ForbiddenError } from "@/lib/errors";
import { authoriseActor, type ActorRef, type RequestContext } from "@/modules/identity/server";
import {
  canChangeParticipantStatus,
  isRecordId,
  overrideReasonSchema,
  PARTICIPANT_FIELDS,
  PARTICIPANT_STATUSES,
  participantSchema,
  rulesAffectedBy,
  type ParticipantField,
  type ParticipantStatus,
  type ParticipantValues,
} from "../domain/participant";
import type { ParticipantDeps, ParticipantRef, ParticipantRepositories, PossibleDuplicate } from "./ports";

type Context = Pick<RequestContext, "ip">;

/** Staff's explicit decision to save despite a warning: the matches they were shown, and why it is someone else. */
export type DuplicateOverride = { acknowledgedIds: readonly string[]; reason: string };

type Invalid = { status: "invalid"; fieldErrors: Record<string, string[] | undefined> };
type EmailInUse = { status: "email_in_use"; by: ParticipantRef };
/** Nothing was saved. Show the matches; saving needs an override that names them all and gives a reason. */
type PossibleDuplicates = { status: "possible_duplicates"; matches: PossibleDuplicate[]; reasonError?: string };

const todayOf = (deps: ParticipantDeps) => deps.now().toISOString().slice(0, 10);

/** The warning to show, or the accepted reason. Call it only with at least one match. */
function reviewOverride(matches: PossibleDuplicate[], override: DuplicateOverride | undefined): PossibleDuplicates | { status: "accepted"; reason: string } {
  // A match staff haven't seen (it appeared since) is shown first; an old reason doesn't cover it.
  if (!override || matches.some((m) => !override.acknowledgedIds.includes(m.id))) return { status: "possible_duplicates", matches };
  const reason = overrideReasonSchema.safeParse(override.reason);
  return reason.success
    ? { status: "accepted", reason: reason.data }
    : { status: "possible_duplicates", matches, reasonError: reason.error.issues[0].message };
}

type AuditBase = { organisationId: string; actorId: string; entityType: "Participant"; entityId: string; ip: string | null };
const auditBase = (actor: ActorRef, entityId: string, ctx: Context): AuditBase => ({
  organisationId: actor.organisationId,
  actorId: actor.userId,
  entityType: "Participant",
  entityId,
  ip: ctx.ip,
});

const recordOverride = (r: ParticipantRepositories, base: AuditBase, matches: PossibleDuplicate[], reason: string) =>
  r.audit.record({
    ...base,
    action: "participant.duplicate_overridden",
    metadata: { matches: matches.map((m) => ({ participantId: m.id, rules: m.rules })) },
    after: { reason },
  });

export type CreateParticipantResult =
  | { status: "created"; id: string; participantNumber: string }
  | Invalid
  | EmailInUse
  | PossibleDuplicates;

/** Registers a participant. Creates no login account and sends no email. */
export async function createParticipant(
  deps: ParticipantDeps,
  actor: ActorRef,
  raw: unknown,
  ctx: Context,
  override?: DuplicateOverride,
): Promise<CreateParticipantResult> {
  const parsed = participantSchema(todayOf(deps)).safeParse(raw);

  return deps.store.transaction(async (r): Promise<CreateParticipantResult> => {
    const permissions = await authoriseActor(r.identity, actor, "participants.create", { lock: true });
    // A warning names existing participants, so whoever registers people must be allowed to see them.
    if (!permissions.has("participants.read")) throw new ForbiddenError("participants.read");
    if (!parsed.success) return { status: "invalid", fieldErrors: parsed.error.flatten().fieldErrors };
    const values = parsed.data;

    await r.participants.lockRegistry(actor.organisationId);
    const by = values.email && (await r.participants.findByEmail(actor.organisationId, values.email));
    if (by) return { status: "email_in_use", by };

    const matches = await r.participants.findPossibleDuplicates(actor.organisationId, values, rulesAffectedBy(PARTICIPANT_FIELDS));
    const review = matches.length > 0 ? reviewOverride(matches, override) : null;
    if (review?.status === "possible_duplicates") return review;

    const participantNumber = await r.participants.allocateNumber(actor.organisationId);
    const { id } = await r.participants.create(actor.organisationId, participantNumber, values, actor.userId);
    const base = auditBase(actor, id, ctx);
    await r.audit.record({ ...base, action: "participant.created", metadata: { participantNumber } });
    if (review) await recordOverride(r, base, matches, review.reason);
    return { status: "created", id, participantNumber };
  });
}

export type UpdateParticipantResult =
  | { status: "updated"; fields: ParticipantField[] }
  | { status: "unchanged" }
  | { status: "not_found" }
  | { status: "archived" }
  /** Someone else saved the record after this form was opened. */
  | { status: "conflict" }
  | Invalid
  | EmailInUse
  | PossibleDuplicates;

/**
 * Replaces the participant's editable fields; a field left out is cleared.
 * `expectedUpdatedAt` is the version the editor was looking at.
 */
export async function updateParticipant(
  deps: ParticipantDeps,
  actor: ActorRef,
  input: { id: string; expectedUpdatedAt: string; values: unknown },
  ctx: Context,
  override?: DuplicateOverride,
): Promise<UpdateParticipantResult> {
  const parsed = participantSchema(todayOf(deps)).safeParse(input.values);

  return deps.store.transaction(async (r): Promise<UpdateParticipantResult> => {
    const permissions = await authoriseActor(r.identity, actor, "participants.update", { lock: true });
    if (!permissions.has("participants.read")) throw new ForbiddenError("participants.read");
    if (!isRecordId(input.id)) return { status: "not_found" };

    await r.participants.lockRegistry(actor.organisationId);
    const current = await r.participants.lock(actor.organisationId, input.id);
    if (!current) return { status: "not_found" };
    if (current.status === "ARCHIVED") return { status: "archived" };
    if (current.updatedAt.toISOString() !== input.expectedUpdatedAt) return { status: "conflict" };
    if (!parsed.success) return { status: "invalid", fieldErrors: parsed.error.flatten().fieldErrors };

    const values = parsed.data;
    const fields = PARTICIPANT_FIELDS.filter((f) => current[f] !== values[f]);
    if (fields.length === 0) return { status: "unchanged" };

    const by = fields.includes("email") && values.email && (await r.participants.findByEmail(actor.organisationId, values.email));
    if (by) return { status: "email_in_use", by };

    const rules = rulesAffectedBy(fields);
    const matches = rules.length > 0 ? await r.participants.findPossibleDuplicates(actor.organisationId, values, rules, current.id) : [];
    const review = matches.length > 0 ? reviewOverride(matches, override) : null;
    if (review?.status === "possible_duplicates") return review;

    await r.participants.update(actor.organisationId, current, values, actor.userId);
    const only = (source: ParticipantValues) => Object.fromEntries(fields.map((f) => [f, source[f]])) as Partial<ParticipantValues>;
    const base = auditBase(actor, current.id, ctx);
    await r.audit.record({ ...base, action: "participant.updated", metadata: { fields }, before: only(current), after: only(values) });
    if (review) await recordOverride(r, base, matches, review.reason);
    return { status: "updated", fields };
  });
}

export type ParticipantStatusResult =
  | { status: "changed"; from: ParticipantStatus; to: ParticipantStatus }
  | { status: "unchanged" }
  | { status: "not_found" }
  | { status: "not_allowed"; from: ParticipantStatus };

/** Activates, deactivates, archives or restores. Nothing else about the record changes, and no record is ever deleted. */
export async function setParticipantStatus(
  deps: ParticipantDeps,
  actor: ActorRef,
  input: { id: string; status: string },
  ctx: Context,
): Promise<ParticipantStatusResult> {
  return deps.store.transaction(async (r): Promise<ParticipantStatusResult> => {
    await authoriseActor(r.identity, actor, "participants.update", { lock: true });
    const to = PARTICIPANT_STATUSES.find((s) => s === input.status);
    const current = to && isRecordId(input.id) ? await r.participants.lock(actor.organisationId, input.id) : null;
    if (!to || !current) return { status: "not_found" };
    if (current.status === to) return { status: "unchanged" };
    if (!canChangeParticipantStatus(current.status, to)) return { status: "not_allowed", from: current.status };

    await r.participants.setStatus(actor.organisationId, current.id, to, actor.userId);
    await r.audit.record({ ...auditBase(actor, current.id, ctx), action: "participant.status_changed", metadata: { from: current.status, to } });
    return { status: "changed", from: current.status, to };
  });
}
