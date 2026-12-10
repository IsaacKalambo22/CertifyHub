# ADR-011: HTML-based PDF rendering with Chromium

- Status: Accepted
- Date: 2026-12-10

## Context

Certificates need precise, branded layout with good typography and QR images.

## Decision

Render certificates as HTML from versioned JSON template configurations, then print to PDF with Playwright's Chromium. The renderer sits behind a `PdfRenderer` interface so it can move to a separate worker or container later.

## Consequences

+ Full CSS layout, web fonts, easy previews in the browser.
− Chromium is heavy (image size, memory); concurrency must be bounded.
− No admin-supplied HTML, to keep rendering safe.
