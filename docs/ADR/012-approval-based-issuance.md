# ADR-012: Approval-based certificate issuance

- Status: Accepted
- Date: 2026-12-10

## Context

Mandatory approval is a confirmed product decision. Separation of duties reduces fraud and mistakes.

## Decision

Passing never issues a certificate automatically. Eligible enrolments are grouped into issuance batches prepared by one user and approved by a different user with `certificates.issue`. Approval binds to the result version; a changed result invalidates the item.

## Consequences

+ Every certificate has a traceable, authorised origin.
− Single-person organisations need a second approver (configurable policy later).
