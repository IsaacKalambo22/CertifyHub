import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { AUDIT_ENTITY_TYPES, parseAuditMetadata, type AuditEvent } from "../domain/events";

/** A Prisma transaction client (or the root client, for standalone events). */
export type AuditWriter = Pick<Prisma.TransactionClient, "auditLog">;

/**
 * Appends one audit entry. Call it with the transaction client of the change
 * being audited, so the entry and the change commit or roll back together.
 * Metadata is validated against the event's allowlist; a violation throws,
 * which rolls the whole transaction back.
 */
export async function recordAudit(tx: AuditWriter, event: AuditEvent): Promise<void> {
  const metadata = parseAuditMetadata(event.action, event.metadata);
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
      metadata: metadata as Prisma.InputJsonObject,
      requestId: event.requestId ?? null,
      ip: event.ip ?? null,
    },
  });
}
