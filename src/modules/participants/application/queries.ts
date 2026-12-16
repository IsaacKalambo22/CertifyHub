import { ForbiddenError } from "@/lib/errors";
import { listEntityHistory } from "@/modules/audit";
import { authoriseActor, type ActorRef } from "@/modules/identity/server";
import { isPersonalField, isRecordId, type ParticipantStatus } from "../domain/participant";
import type { ParticipantDeps, ParticipantFilter, ParticipantSummary, PersonalDetails } from "./ports";

export const PARTICIPANTS_PAGE_SIZE = 25;
/** Everyone except archived records: the directory's default, and what the dashboard calls "participants". */
export const CURRENT_STATUSES: readonly ParticipantStatus[] = ["ACTIVE", "INACTIVE"];

export async function listParticipants(deps: ParticipantDeps, actor: ActorRef, filter: ParticipantFilter & { page?: number }) {
  const { identity, participants } = deps.store.repositories;
  await authoriseActor(identity, actor, "participants.read");
  const { page: requested = 1, ...where } = { ...filter, statuses: filter.statuses ?? CURRENT_STATUSES };
  const total = await participants.count(actor.organisationId, where);
  const pageCount = Math.max(1, Math.ceil(total / PARTICIPANTS_PAGE_SIZE));
  const page = Math.min(pageCount, Math.max(1, Math.floor(requested) || 1));
  const items = await participants.list(actor.organisationId, where, { skip: (page - 1) * PARTICIPANTS_PAGE_SIZE, take: PARTICIPANTS_PAGE_SIZE });
  return { items, total, page, pageCount };
}

export type ParticipantView = {
  participant: ParticipantSummary;
  /** Null when the actor lacks `participants.update`; then they were never read from the database. */
  personal: PersonalDetails | null;
  canUpdate: boolean;
};

/** One participant of the actor's organisation. Null when there is none with this id there. */
export async function getParticipant(deps: ParticipantDeps, actor: ActorRef, id: string): Promise<ParticipantView | null> {
  const { identity, participants } = deps.store.repositories;
  const permissions = await authoriseActor(identity, actor, "participants.read");
  const participant = isRecordId(id) ? await participants.find(actor.organisationId, id) : null;
  if (!participant) return null;
  const canUpdate = permissions.has("participants.update");
  return { participant, personal: canUpdate ? await participants.findPersonalDetails(actor.organisationId, id) : null, canUpdate };
}

export type HistoryChange = { field: string } & ({ hidden: true } | { hidden: false; before: string | null; after: string | null });
export type ParticipantHistoryEntry = {
  id: string;
  at: Date;
  action: string;
  actorName: string;
  metadata: Record<string, unknown>;
  changes: HistoryChange[];
  /** Why a duplicate warning was overridden. Free text, so only for those who may see personal details. */
  reason: string | null;
};

/**
 * The participant's audit trail with old and new values. Needs `audit.read`
 * as well as `participants.read`. Without `participants.update`, personal
 * details show that they changed, never what they were.
 */
export async function getParticipantHistory(deps: ParticipantDeps, actor: ActorRef, id: string): Promise<ParticipantHistoryEntry[]> {
  const { identity, participants } = deps.store.repositories;
  const permissions = await authoriseActor(identity, actor, "audit.read");
  if (!permissions.has("participants.read")) throw new ForbiddenError("participants.read");
  if (!isRecordId(id) || !(await participants.find(actor.organisationId, id))) return [];
  const mayReadPersonal = permissions.has("participants.update");

  const entries = await listEntityHistory({ organisationId: actor.organisationId, entityType: "Participant", entityId: id, limit: 50 });
  const value = (side: Record<string, unknown> | null, field: string) => (side?.[field] ?? null) as string | null;
  return entries.map((e) => ({
    id: e.id,
    at: e.at,
    action: e.action,
    actorName: e.actor ? e.actor.name || e.actor.email : "a removed user",
    metadata: e.metadata,
    changes:
      e.action !== "participant.updated"
        ? []
        : (e.metadata.fields as string[]).map((field) =>
            isPersonalField(field) && !mayReadPersonal
              ? { field, hidden: true }
              : { field, hidden: false, before: value(e.before, field), after: value(e.after, field) },
          ),
    reason: mayReadPersonal ? value(e.after, "reason") : null,
  }));
}

export const PARTICIPANT_OVERVIEW_DAYS = 30;

export type ParticipantOverview = {
  /** Active and inactive. */
  current: number;
  active: number;
  inactive: number;
  archived: number;
  withoutEmail: number;
  addedRecently: number;
};

/** Counts for the dashboard: no names or other details. */
export async function getParticipantOverview(deps: ParticipantDeps, actor: ActorRef): Promise<ParticipantOverview> {
  const { identity, participants } = deps.store.repositories;
  await authoriseActor(identity, actor, "participants.read");
  const since = new Date(deps.now().getTime() - PARTICIPANT_OVERVIEW_DAYS * 24 * 60 * 60 * 1000);
  const [status, withoutEmail, addedRecently] = await Promise.all([
    participants.statusCounts(actor.organisationId),
    participants.count(actor.organisationId, { statuses: CURRENT_STATUSES, hasEmail: false }),
    participants.countCreatedSince(actor.organisationId, since),
  ]);
  return {
    current: status.ACTIVE + status.INACTIVE,
    active: status.ACTIVE,
    inactive: status.INACTIVE,
    archived: status.ARCHIVED,
    withoutEmail,
    addedRecently,
  };
}
