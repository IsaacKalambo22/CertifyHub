// Public contract of the audit module.
export { AUDIT_CHANGE_SCHEMAS, AUDIT_METADATA_SCHEMAS, AuditMetadataError, parseAuditChange, parseAuditMetadata } from "./domain/events";
export type { AuditAction, AuditEntityType, AuditEvent, AuditMetadata } from "./domain/events";
export { recordAudit } from "./infrastructure/record-audit";
export type { AuditWriter } from "./infrastructure/record-audit";
export { countAuditEntries, listAuditEntries, listEntityHistory, listRecentActivity } from "./infrastructure/queries";
export type { ActivitySubject, AuditChange, AuditEntry, RecentActivity } from "./infrastructure/queries";
