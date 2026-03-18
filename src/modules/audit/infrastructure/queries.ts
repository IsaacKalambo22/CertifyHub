import "server-only";
import { db } from "@/infrastructure/database/client";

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
