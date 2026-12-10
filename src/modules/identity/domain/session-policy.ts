/**
 * Decides whether a signed session token may still be honoured.
 * Pure: no I/O, so it is unit-tested directly. See ADR-003.
 */
export type SessionUserState = {
  status: "ACTIVE" | "INVITED" | "DISABLED";
  sessionVersion: number;
};

export type SessionRejection = "USER_NOT_FOUND" | "USER_NOT_ACTIVE" | "SESSION_REVOKED";

export function evaluateSession(
  user: SessionUserState | null,
  tokenSessionVersion: number,
): { valid: true } | { valid: false; reason: SessionRejection } {
  if (!user) return { valid: false, reason: "USER_NOT_FOUND" };
  if (user.status !== "ACTIVE") return { valid: false, reason: "USER_NOT_ACTIVE" };
  if (user.sessionVersion !== tokenSessionVersion) return { valid: false, reason: "SESSION_REVOKED" };
  return { valid: true };
}
