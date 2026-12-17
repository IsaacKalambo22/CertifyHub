import "server-only";
import { db } from "@/infrastructure/database/client";
import type { AuditAction, AuditEntityType } from "../domain/events";

export type AuditEntry = {
  id: string;
  action: string;
  at: Date;
  entityType: string;
  entityId: string | null;
  actor: { id: string; name: string | null; email: string } | null;
  /** Already restricted to the event's allowlist when it was written. */
  metadata: Record<string, unknown>;
};

/**
 * Newest-first audit entries about the given entities, or performed by
 * `actorId`, inside one organisation only. Callers check `audit.read`.
 */
export async function listAuditEntries(input: {
  organisationId: string;
  entityIds?: string[];
  actorId?: string;
  limit?: number;
}): Promise<AuditEntry[]> {
  const or = [
    ...(input.entityIds?.length ? [{ entityId: { in: input.entityIds } }] : []),
    ...(input.actorId ? [{ actorId: input.actorId }] : []),
  ];
  if (or.length === 0) return [];
  const rows = await db.auditLog.findMany({
    where: { organisationId: input.organisationId, OR: or },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    take: Math.min(input.limit ?? 50, 200),
    select: {
      id: true,
      action: true,
      at: true,
      entityType: true,
      entityId: true,
      metadata: true,
      actor: { select: { id: true, name: true, email: true } },
    },
  });
  return rows.map((r) => ({ ...r, metadata: (r.metadata ?? {}) as Record<string, unknown> }));
}

export type AuditChange = AuditEntry & { before: Record<string, unknown> | null; after: Record<string, unknown> | null };

/**
 * One record's entries, newest first, WITH the before and after values, which
 * may be personal data. The only query that returns them: callers check
 * `audit.read` and remove the fields the reader may not see.
 */
export async function listEntityHistory(input: {
  organisationId: string;
  entityType: AuditEntityType;
  entityId: string;
  limit: number;
}): Promise<AuditChange[]> {
  const rows = await db.auditLog.findMany({
    where: { organisationId: input.organisationId, entityType: input.entityType, entityId: input.entityId },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    take: Math.min(input.limit, 200),
    select: {
      id: true,
      action: true,
      at: true,
      entityType: true,
      entityId: true,
      metadata: true,
      before: true,
      after: true,
      actor: { select: { id: true, name: true, email: true } },
    },
  });
  return rows.map((r) => ({
    ...r,
    metadata: (r.metadata ?? {}) as Record<string, unknown>,
    before: r.before as Record<string, unknown> | null,
    after: r.after as Record<string, unknown> | null,
  }));
}

/**
 * Whom an entry is about (for an invitation: the person invited). Participants
 * are identified by number only: the feed is a summary, not their record.
 */
export type ActivitySubject =
  | { kind: "user"; id: string; name: string | null; email: string }
  | { kind: "participant"; id: string; participantNumber: string }
  | { kind: "programme"; id: string; code: string }
  | { kind: "enrolment"; id: string; enrolmentNumber: string }
  | { kind: "import"; id: string; type: "PARTICIPANTS" | "ENROLMENTS" };
export type RecentActivity = AuditEntry & { subject: ActivitySubject | null };

/** The organisation's newest entries, without sign-ins (they would drown the rest). Callers check `audit.read`. */
export async function listRecentActivity(organisationId: string, limit: number): Promise<RecentActivity[]> {
  const rows = await db.auditLog.findMany({
    where: { organisationId, NOT: { action: { in: ["user.signed_in", "user.sign_in_failed"] } } },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    take: Math.min(limit, 50),
    select: {
      id: true,
      action: true,
      at: true,
      entityType: true,
      entityId: true,
      metadata: true,
      actor: { select: { id: true, name: true, email: true } },
    },
  });
  const idsOf = (type: string) => rows.filter((r) => r.entityType === type && r.entityId).map((r) => r.entityId!);
  const person = { id: true, name: true, email: true } as const;
  const [users, invitations, participants, programmes, enrolments, imports] = await Promise.all([
    db.user.findMany({ where: { id: { in: idsOf("User") } }, select: person }),
    db.invitation.findMany({ where: { organisationId, id: { in: idsOf("Invitation") } }, select: { id: true, user: { select: person } } }),
    db.participant.findMany({ where: { organisationId, id: { in: idsOf("Participant") } }, select: { id: true, participantNumber: true } }),
    db.programme.findMany({ where: { organisationId, id: { in: idsOf("Programme") } }, select: { id: true, code: true } }),
    db.enrolment.findMany({ where: { organisationId, id: { in: idsOf("Enrolment") } }, select: { id: true, enrolmentNumber: true } }),
    db.importBatch.findMany({ where: { organisationId, id: { in: idsOf("ImportBatch") } }, select: { id: true, type: true } }),
  ]);
  const subjects = new Map<string, RecentActivity["subject"]>([
    ...users.map((u) => [u.id, { kind: "user", ...u }] as const),
    ...invitations.map((i) => [i.id, { kind: "user", ...i.user }] as const),
    ...participants.map((p) => [p.id, { kind: "participant", ...p }] as const),
    ...programmes.map((p) => [p.id, { kind: "programme", ...p }] as const),
    ...enrolments.map((e) => [e.id, { kind: "enrolment", ...e }] as const),
    ...imports.map((b) => [b.id, { kind: "import", ...b }] as const),
  ]);
  return rows.map((r) => ({
    ...r,
    metadata: (r.metadata ?? {}) as Record<string, unknown>,
    subject: (r.entityId && subjects.get(r.entityId)) || null,
  }));
}

/** How often something happened in the organisation since a date. Callers check `audit.read`. */
export function countAuditEntries(organisationId: string, action: AuditAction, since: Date): Promise<number> {
  return db.auditLog.count({ where: { organisationId, action, at: { gte: since } } });
}
