# ADR-002: PostgreSQL with Prisma ORM 7

- Status: Accepted
- Date: 2026-12-10

## Context

The domain is relational with strong integrity needs (unique numbering, partial unique indexes, transactions, row locks).

## Decision

Use PostgreSQL 17 and Prisma ORM 7 with the `@prisma/adapter-pg` driver adapter and `prisma.config.ts`. Features Prisma cannot express (partial indexes, check constraints, grants) go in raw SQL inside migrations. Major version is pinned.

## Consequences

+ Typed queries, migrations, good DX.
− Prisma 7 changed connection setup; adapter and Auth.js adapter compatibility must be verified in Milestone 1 before building on it.
− Some constraints live outside `schema.prisma` and must be documented in DATABASE.md.
