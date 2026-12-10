# ADR-006: Server Actions for application mutations

- Status: Accepted
- Date: 2026-12-10

## Context

Next.js Server Actions provide typed mutations without a hand-written API, but are publicly reachable POST endpoints.

## Decision

Use Server Actions for UI mutations. Each action authenticates, checks a permission, validates with Zod, then calls a use case. Reads go through a server-only Data Access Layer returning DTOs. Route handlers are used for auth, health, file downloads and any future integration API.

## Consequences

+ Less boilerplate, end-to-end types.
− Actions must never contain business logic; reviewed against this rule.
− A REST API for integrations will be a separate, later surface over the same use cases.
