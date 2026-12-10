# ADR-010: External S3-compatible object storage

- Status: Accepted
- Date: 2026-12-10

## Context

PDFs and uploads must survive container restarts and be portable across hosts.

## Decision

Store files in S3-compatible storage behind a `StorageService` interface (MinIO locally). Buckets are private; downloads use short-lived signed URLs from authorised routes. The database stores keys and checksums, not file contents.

## Consequences

+ Stateless application containers; provider-agnostic.
− One more service to run and back up.
