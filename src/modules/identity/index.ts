// Public contract of the identity module.
export { evaluateSession } from "./domain/session-policy";
export type { SessionRejection, SessionUserState } from "./domain/session-policy";
export { loginSchema, newPasswordSchema, PASSWORD_MIN, PASSWORD_MAX } from "./domain/credentials";
export type { LoginInput } from "./domain/credentials";
export { evaluateRoleChange, canChangeStatus, SUPER_ADMIN_ROLE } from "./domain/role-grant-policy";
export type { RoleChangeDecision, RoleChangeRejection, RoleChangeRequest } from "./domain/role-grant-policy";
// Database-backed parts (store, repositories, guards) are exported from ./server.
