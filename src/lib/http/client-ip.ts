import { isIP } from "node:net";

/**
 * Reads the client IP from the one header the trusted reverse proxy sets.
 * Never trusts a header by default: without configuration it returns null
 * and callers skip per-IP limits (per-account limits still apply).
 *
 * For X-Forwarded-For the right-most entry is used: it is the one appended by
 * our proxy; entries to its left are client-controlled.
 */
export function extractClientIp(headers: Headers, headerName: string | undefined): string | null {
  if (!headerName) return null;
  const raw = headers.get(headerName);
  if (!raw) return null;
  const candidate = (headerName === "x-forwarded-for" ? raw.split(",").at(-1) : raw)?.trim() ?? "";
  return isIP(candidate) ? candidate : null;
}
