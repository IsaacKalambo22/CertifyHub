// Public contract of the audit module.
export { AUDIT_METADATA_SCHEMAS, AuditMetadataError, parseAuditMetadata } from "./domain/events";
export type { AuditAction, AuditEntityType, AuditEvent, AuditMetadata } from "./domain/events";
export { recordAudit } from "./infrastructure/record-audit";
export type { AuditWriter } from "./infrastructure/record-audit";
export { countAuditEntries, listAuditEntries, listRecentActivity } from "./infrastructure/queries";
export type { AuditEntry, RecentActivity } from "./infrastructure/queries";
