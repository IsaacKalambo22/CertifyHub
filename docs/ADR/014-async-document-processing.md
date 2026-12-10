# ADR-014: Asynchronous document processing later

- Status: Accepted
- Date: 2026-12-10

## Context

Large imports and issuance batches will exceed request time limits eventually, but a job system is premature for the MVP.

## Decision

Imports and PDF generation run through a `JobRunner` interface. The MVP implementation runs in-process with bounded batch sizes. Later, a worker using pg-boss on the existing PostgreSQL replaces it without changing use cases. Every job is idempotent and resumable.

## Consequences

+ No new infrastructure now; clear upgrade path.
− Size limits in the MVP must be enforced and communicated in the UI.
