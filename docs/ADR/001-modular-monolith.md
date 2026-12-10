# ADR-001: Modular monolith rather than microservices

- Status: Accepted
- Date: 2026-12-10

## Context

CertifyHub starts with one organisation and a small team. Distributed services would add deployment, networking and consistency problems without solving a current one.

## Decision

Build a single Next.js application split into domain modules under `src/modules`. Modules talk only through each module's `index.ts` contract. Infrastructure adapters live in `src/infrastructure`.

## Consequences

+ One deployable, one database, simple transactions across modules.
+ Boundaries allow later extraction (PDF renderer, import worker).
− Boundary discipline must be enforced by lint rules and review, not by the network.
