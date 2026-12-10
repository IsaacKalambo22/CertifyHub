# ADR-004: Permission-based RBAC

- Status: Accepted
- Date: 2026-12-10

## Context

Users may hold several responsibilities; role names will change as organisations differ.

## Decision

Authorisation checks permissions (`certificates.issue`), never role names. Roles are seeded bundles of permissions, assigned per organisation via `UserRole`. The permission catalogue is a single TypeScript source from which the `Permission` type and the seed are derived.

## Consequences

+ Roles can be reshaped without code changes.
+ Type-checked permission keys.
− Slightly more data modelling than a single role column.
