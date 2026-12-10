# ADR-007: One shared import engine

- Status: Accepted
- Date: 2026-12-10

## Context

Participants, enrolments and results all need CSV/XLSX upload, mapping, validation, staging, confirmation and reporting.

## Decision

Build one import engine (`modules/imports`) with a pipeline of upload → parse → map → validate → stage → process → report. Each import type plugs in a definition: target fields, row schema, matcher, and committer. Results batches use the same `ImportBatch`/`ImportRow` tables (type = RESULTS).

## Consequences

+ One implementation of security checks, staging and error reporting.
− The engine's plug-in interface must be designed carefully up front.
