# ADR-008: Separate Participant and User entities

- Status: Accepted
- Date: 2026-12-10

## Context

Admins register and import participants who may never log in; some later claim their record.

## Decision

`Participant` (the credential holder) and `User` (a login identity) are separate entities with an optional one-to-one link. Linking happens only after email verification or through a claim token.

## Consequences

+ Imports never create accounts or send emails unless asked.
+ Staff users need not be participants.
− Claiming and duplicate handling need explicit workflows (see WORKFLOWS.md §1).
