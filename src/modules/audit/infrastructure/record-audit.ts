import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { AUDIT_ENTITY_TYPES, parseAuditChange, parseAuditMetadata, type AuditEvent } from "../domain/events";

/** A Prisma transaction client (or the root client, for standalone events). */
export type AuditWriter = Pick<Prisma.TransactionClient, "auditLog">;

/**
 * Appends one audit entry. Call it with the transaction client of the change
 * being audited, so the entry and the change commit or roll back together.
 * Metadata (and before/after values) are validated against the event's allowlist; a violation throws,
 * which rolls the whole transaction back.
 */
export async function recordAudit(tx: AuditWriter, event: AuditEvent): Promise<void> {
  const metadata = parseAuditMetadata(event.action, event.metadata);
  const before = parseAuditChange(event.action, "before", event.before);
  const after = parseAuditChange(event.action, "after", event.after);
  if (!AUDIT_ENTITY_TYPES.includes(event.entityType)) {
    throw new Error(`Unknown audit entity type: ${String(event.entityType)}`);
  }
  await tx.auditLog.create({
    data: {
      organisationId: event.organisationId,
      actorId: event.actorId,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      before: before ? (before as Prisma.InputJsonObject) : Prisma.DbNull,
      after: after ? (after as Prisma.InputJsonObject) : Prisma.DbNull,
      metadata: metadata as Prisma.InputJsonObject,
      requestId: event.requestId ?? null,
      ip: event.ip ?? null,
    },
  });
}
