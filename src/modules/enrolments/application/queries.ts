import { ForbiddenError } from "@/lib/errors";
import { authoriseActor, type ActorRef } from "@/modules/identity/server";
import type { Permission } from "@/lib/permissions";
import {
  ACTIVE_ENROLMENT_STATUSES,
  acceptsEnrolments,
  actionsFor,
  ENROLMENT_ACTIONS,
  isRecordId,
  type EnrolmentAction,
  type EnrolmentStatus,
} from "../domain/enrolment";
import type { EnrolmentDeps, EnrolmentRepositories } from "./ports";

export const ENROLMENTS_PAGE_SIZE = 50;

/** `enrolments.read`, plus whatever else the view shows. */
async function authorise(r: Pick<EnrolmentRepositories, "identity">, actor: ActorRef, also: Permission[]) {
  const permissions = await authoriseActor(r.identity, actor, "enrolments.read");
  for (const needed of also) if (!permissions.has(needed)) throw new ForbiddenError(needed);
  return permissions;
}

export type ProgrammeEnrolmentSummary = {
  counts: Record<EnrolmentStatus, number>;
  /** Places taken: everything but withdrawn and cancelled. */
  active: number;
  capacity: number | null;
  /** Whether the programme takes new enrolments now (published or in progress, with a place left). */
  open: boolean;
};

const summarise = (counts: Record<EnrolmentStatus, number>, programme: { status: Parameters<typeof acceptsEnrolments>[0]; capacity: number | null }): ProgrammeEnrolmentSummary => {
  const active = ACTIVE_ENROLMENT_STATUSES.reduce((sum, s) => sum + counts[s], 0);
  return {
    counts,
    active,
    capacity: programme.capacity,
    open: acceptsEnrolments(programme.status) && (programme.capacity === null || active < programme.capacity),
  };
};

/** Counts for a programme's page. Null when there is no such programme in the organisation. */
export async function getProgrammeEnrolmentSummary(deps: EnrolmentDeps, actor: ActorRef, programmeId: string): Promise<ProgrammeEnrolmentSummary | null> {
  const r = deps.store.repositories;
  await authorise(r, actor, ["programmes.read"]);
  const programme = isRecordId(programmeId) ? await r.enrolments.findProgramme(actor.organisationId, programmeId) : null;
  if (!programme) return null;
  return summarise(await r.enrolments.programmeStatusCounts(actor.organisationId, programme.id), programme);
}

/** A programme's enrolments with participant names. Needs `participants.read` and `programmes.read` too. */
export async function listProgrammeEnrolments(
  deps: EnrolmentDeps,
  actor: ActorRef,
  programmeId: string,
  filter: { statuses?: readonly EnrolmentStatus[]; page?: number },
) {
  const r = deps.store.repositories;
  const permissions = await authorise(r, actor, ["programmes.read", "participants.read"]);
  const programme = isRecordId(programmeId) ? await r.enrolments.findProgramme(actor.organisationId, programmeId) : null;
  if (!programme) return null;
  // Like the page: withdrawn and cancelled enrolments only when asked for.
  const statuses = filter.statuses ?? ACTIVE_ENROLMENT_STATUSES;
  const total = await r.enrolments.countForProgramme(actor.organisationId, programme.id, statuses);
  const pageCount = Math.max(1, Math.ceil(total / ENROLMENTS_PAGE_SIZE));
  const page = Math.min(pageCount, Math.max(1, Math.floor(filter.page ?? 1) || 1));
  const [items, counts] = await Promise.all([
    r.enrolments.listForProgramme(actor.organisationId, programme.id, statuses, { skip: (page - 1) * ENROLMENTS_PAGE_SIZE, take: ENROLMENTS_PAGE_SIZE }),
    r.enrolments.programmeStatusCounts(actor.organisationId, programme.id),
  ]);
  return { programme, items, total, page, pageCount, summary: summarise(counts, programme), canManage: permissions.has("enrolments.manage") };
}

/** A participant's enrolments, newest first. Null when there is no such participant in the organisation. */
export async function listParticipantEnrolments(deps: EnrolmentDeps, actor: ActorRef, participantId: string) {
  const r = deps.store.repositories;
  await authorise(r, actor, ["programmes.read", "participants.read"]);
  if (!isRecordId(participantId) || !(await r.enrolments.findParticipant(actor.organisationId, participantId))) return null;
  return r.enrolments.listForParticipant(actor.organisationId, participantId);
}

/** One enrolment with its participant, programme and full status history. */
export async function getEnrolment(deps: EnrolmentDeps, actor: ActorRef, id: string) {
  const r = deps.store.repositories;
  const permissions = await authorise(r, actor, ["programmes.read", "participants.read"]);
  const enrolment = isRecordId(id) ? await r.enrolments.find(actor.organisationId, id) : null;
  if (!enrolment) return null;
  const [participant, programme, history] = await Promise.all([
    r.enrolments.findParticipant(actor.organisationId, enrolment.participantId),
    r.enrolments.findProgramme(actor.organisationId, enrolment.programmeId),
    r.enrolments.history(actor.organisationId, enrolment.id),
  ]);
  // Both are guaranteed by the composite foreign keys.
  if (!participant || !programme) throw new Error("Enrolment without its participant or programme");
  const canManage = permissions.has("enrolments.manage");
  /** What the buttons offer; the use case checks again. */
  const actions: EnrolmentAction[] = canManage
    ? actionsFor(enrolment.status).filter((a) => {
        const allowed = ENROLMENT_ACTIONS[a].programme as readonly string[] | null;
        return allowed === null || allowed.includes(programme.status);
      })
    : [];
  return { enrolment, participant, programme, history, canManage, actions };
}

/**
 * Of these participants, the ones already actively enrolled in the programme.
 * Used to mark search results before bulk enrolment.
 */
export async function enrolledAmong(deps: EnrolmentDeps, actor: ActorRef, programmeId: string, participantIds: readonly string[]): Promise<Set<string>> {
  const r = deps.store.repositories;
  await authorise(r, actor, ["programmes.read"]);
  if (!isRecordId(programmeId)) return new Set();
  return r.enrolments.activeParticipantIds(actor.organisationId, programmeId, participantIds.filter(isRecordId));
}

export type EnrolmentOverview = {
  /** Everything but withdrawn and cancelled. */
  active: number;
  /** Self-enrolments waiting for staff (from M3.5). */
  awaitingConfirmation: number;
  enrolled: number;
  inProgress: number;
  completed: number;
};

/** Counts for the dashboard. */
export async function getEnrolmentOverview(deps: EnrolmentDeps, actor: ActorRef): Promise<EnrolmentOverview> {
  const r = deps.store.repositories;
  await authorise(r, actor, []);
  const counts = await r.enrolments.statusCounts(actor.organisationId);
  return {
    active: ACTIVE_ENROLMENT_STATUSES.reduce((sum, s) => sum + counts[s], 0),
    awaitingConfirmation: counts.REGISTERED,
    enrolled: counts.ENROLLED,
    inProgress: counts.IN_PROGRESS,
    completed: counts.COMPLETED,
  };
}
