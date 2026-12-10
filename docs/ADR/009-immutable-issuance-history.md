# ADR-009: Immutable certificate issuance history

- Status: Accepted
- Date: 2026-12-10

## Context

Certificates are official records; their history must survive revocation, reissue and template changes.

## Decision

Certificates are never deleted or overwritten. Each holds a frozen data snapshot. Revocation and reissue are state changes with events; a reissue is a new certificate linked by `predecessorId`. Each generated PDF is a `CertificateVersion` with a SHA-256 checksum. The audit log is append-only.

## Consequences

+ Full traceability.
− Corrections are always additive, which admins must understand (shown in the UI).
