// Public contract of the identity module.
export { evaluateSession } from "./domain/session-policy";
export type { SessionRejection, SessionUserState } from "./domain/session-policy";
export { loginSchema, newPasswordSchema, PASSWORD_MIN, PASSWORD_MAX } from "./domain/credentials";
export type { LoginInput } from "./domain/credentials";
export {
  registrationSchema,
  acceptInvitationSchema,
  invitationSchema,
  resetPasswordSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  profileSchema,
  emailSchema,
  personNameSchema,
  PASSWORD_RESET_TTL_MINUTES,
  EMAIL_CODE_TTL_MINUTES,
  PENDING_VERIFICATION_TTL_MINUTES,
  INVITATION_TTL_HOURS,
} from "./domain/registration";
export type { RegistrationInput, AcceptInvitationInput, InvitationInput } from "./domain/registration";
export { evaluateRoleChange, canChangeStatus, SUPER_ADMIN_ROLE } from "./domain/role-grant-policy";
export type { RoleChangeDecision, RoleChangeRejection, RoleChangeRequest } from "./domain/role-grant-policy";
// Database-backed parts (store, repositories, guards) are exported from ./server.
