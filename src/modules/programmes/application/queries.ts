import { ForbiddenError } from "@/lib/errors";
import { listEntityHistory } from "@/modules/audit";
import { authoriseActor, type ActorRef } from "@/modules/identity/server";
import { isoDay, isRecordId, type ProgrammeStatus } from "../domain/programme";
import type { Programme, ProgrammeDeps, ProgrammeFilter } from "./ports";

export const PROGRAMMES_PAGE_SIZE = 25;
/** Everything except archived programmes: the list's default. */
export const CURRENT_PROGRAMME_STATUSES: readonly ProgrammeStatus[] = ["DRAFT", "PUBLISHED", "IN_PROGRESS", "COMPLETED"];

export async function listProgrammes(deps: ProgrammeDeps, actor: ActorRef, filter: ProgrammeFilter & { page?: number }) {
  const { identity, programmes } = deps.store.repositories;
  await authoriseActor(identity, actor, "programmes.read");
  const { page: requested = 1, ...where } = { ...filter, statuses: filter.statuses ?? CURRENT_PROGRAMME_STATUSES };
  const total = await programmes.count(actor.organisationId, where);
  const pageCount = Math.max(1, Math.ceil(total / PROGRAMMES_PAGE_SIZE));
  const page = Math.min(pageCount, Math.max(1, Math.floor(requested) || 1));
  const items = await programmes.list(actor.organisationId, where, { skip: (page - 1) * PROGRAMMES_PAGE_SIZE, take: PROGRAMMES_PAGE_SIZE });
  return { items, total, page, pageCount, today: isoDay(deps.now()) };
}

export type ProgrammeView = {
  programme: Programme;
  /** What the actor may do with it. The use cases check again. */
  can: { update: boolean; publish: boolean };
};

/** One programme of the actor's organisation. Null when there is none with this id there. */
export async function getProgramme(deps: ProgrammeDeps, actor: ActorRef, id: string): Promise<ProgrammeView | null> {
  const { identity, programmes } = deps.store.repositories;
  const permissions = await authoriseActor(identity, actor, "programmes.read");
  const programme = isRecordId(id) ? await programmes.find(actor.organisationId, id) : null;
  if (!programme) return null;
  return { programme, can: { update: permissions.has("programmes.update"), publish: permissions.has("programmes.publish") } };
}

export type ProgrammeHistoryEntry = {
  id: string;
  at: Date;
  action: string;
  actorName: string;
  metadata: Record<string, unknown>;
  changes: Array<{ field: string; before: unknown; after: unknown }>;
};

/** The programme's audit trail with old and new values. Needs `audit.read` as well as `programmes.read`. */
export async function getProgrammeHistory(deps: ProgrammeDeps, actor: ActorRef, id: string): Promise<ProgrammeHistoryEntry[]> {
  const { identity, programmes } = deps.store.repositories;
  const permissions = await authoriseActor(identity, actor, "audit.read");
  if (!permissions.has("programmes.read")) throw new ForbiddenError("programmes.read");
  if (!isRecordId(id) || !(await programmes.find(actor.organisationId, id))) return [];

  const entries = await listEntityHistory({ organisationId: actor.organisationId, entityType: "Programme", entityId: id, limit: 50 });
  return entries.map((e) => ({
    id: e.id,
    at: e.at,
    action: e.action,
    actorName: e.actor ? e.actor.name || e.actor.email : "a removed user",
    metadata: e.metadata,
    changes:
      e.action === "programme.updated"
        ? (e.metadata.fields as string[]).map((field) => ({ field, before: e.before?.[field] ?? null, after: e.after?.[field] ?? null }))
        : [],
  }));
}

export type ProgrammeOverview = {
  /** Everything but archived. */
  current: number;
  draft: number;
  published: number;
  inProgress: number;
  completed: number;
  /** Published, with a start date that has come: someone should start them. */
  dueToStart: number;
};

/** Counts for the dashboard (PRD §8: total, ongoing and completed programmes). */
export async function getProgrammeOverview(deps: ProgrammeDeps, actor: ActorRef): Promise<ProgrammeOverview> {
  const { identity, programmes } = deps.store.repositories;
  await authoriseActor(identity, actor, "programmes.read");
  const [status, dueToStart] = await Promise.all([
    programmes.statusCounts(actor.organisationId),
    programmes.countDueToStart(actor.organisationId, isoDay(deps.now())),
  ]);
  return {
    current: CURRENT_PROGRAMME_STATUSES.reduce((sum, s) => sum + status[s], 0),
    draft: status.DRAFT,
    published: status.PUBLISHED,
    inProgress: status.IN_PROGRESS,
    completed: status.COMPLETED,
    dueToStart,
  };
}
