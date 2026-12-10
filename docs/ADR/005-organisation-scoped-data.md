# ADR-005: Organisation-scoped data from day one

- Status: Accepted
- Date: 2026-12-10

## Context

The MVP serves one organisation, but SaaS is a stated future goal. Retrofitting tenancy is expensive and error-prone.

## Decision

Every organisation-owned table carries `organisationId`. Business identifiers are unique per organisation. Repository methods require `organisationId` and always filter by it. The organisation comes from the server session, never from client input. No subscription/tenant-provisioning system is built now.

## Consequences

+ Multi-tenancy later is mostly provisioning and isolation testing.
− Every query carries an extra filter and index column.
