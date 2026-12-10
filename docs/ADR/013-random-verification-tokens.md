# ADR-013: Public verification with secure random tokens

- Status: Accepted
- Date: 2026-12-10

## Context

Verification links and QR codes are public; sequential IDs or certificate numbers would allow enumeration.

## Decision

Each certificate has two independent random tokens (≥128 bits, base64url): `verificationToken` for `/verify/[token]` and `publicToken` for `/credentials/[token]`. QR codes contain only the verification URL. Lookups are by token only and rate limited.

## Consequences

+ No enumeration; achievement-page opt-out doesn't break verification.
− Tokens can't be rotated without reprinting; a leaked link reveals only public fields.
