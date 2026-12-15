import "server-only";
import { db } from "@/infrastructure/database/client";
import type { AuditAction } from "../domain/events";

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

/** An entry with the person it is about (for an invitation: the person invited). */
export type RecentActivity = AuditEntry & { subject: { id: string; name: string | null; email: string } | null };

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
  const [users, invitations] = await Promise.all([
    db.user.findMany({ where: { id: { in: idsOf("User") } }, select: person }),
    db.invitation.findMany({ where: { organisationId, id: { in: idsOf("Invitation") } }, select: { id: true, user: { select: person } } }),
  ]);
  const subjects = new Map<string, RecentActivity["subject"]>([
    ...users.map((u) => [u.id, u] as const),
    ...invitations.map((i) => [i.id, i.user] as const),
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
