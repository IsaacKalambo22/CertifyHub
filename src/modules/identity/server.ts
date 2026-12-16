import "server-only";
import { env } from "@/config/env";
import { db } from "@/infrastructure/database/client";
import { mailer } from "@/infrastructure/email";
import { rateLimiter } from "@/infrastructure/rate-limit";
import type { IdentityDeps } from "./application/deps";
import { PrismaIdentityStore } from "./infrastructure/identity-store";

/**
 * Server-only entry point of the identity module: the database-backed store,
 * the wired dependencies and the use cases. Kept out of index.ts so client
 * components can import the module's schemas without pulling in Prisma.
 */
export const identityStore = new PrismaIdentityStore(db);

export const identityDeps: IdentityDeps = {
  store: identityStore,
  mailer,
  limiter: rateLimiter,
  appUrl: env.APP_URL,
  now: () => new Date(),
};

export type * from "./application/ports";
export type { ActorRef, IdentityDeps, RequestContext } from "./application/deps";
export { authoriseActor } from "./application/authorise";
export { repositoriesFor as identityRepositoriesFor } from "./infrastructure/identity-store";
export { EmailInUseError } from "./application/errors";
export { guardLastSuperAdmin, LastSuperAdminError } from "./application/guards";
export { registerUser, PARTICIPANT_ROLE } from "./application/register-user";
export type { RegisterResult } from "./application/register-user";
export { confirmEmailCode, previewPendingVerification, resendVerificationCode } from "./application/email-verification";
export type { ConfirmEmailResult, ResendVerificationResult, VerificationSubject } from "./application/email-verification";
export {
  acceptInvitation,
  inviteUser,
  previewInvitation,
  resendInvitation,
  revokeInvitation,
} from "./application/invitations";
export type {
  AcceptInvitationResult,
  InvitationPreview,
  InviteResult,
  ResendInvitationResult,
  RevokeInvitationResult,
} from "./application/invitations";
export {
  changePassword,
  previewPasswordReset,
  requestPasswordReset,
  resetPassword,
} from "./application/password";
export type { ChangePasswordResult, Delivery, RequestResetResult, ResetPasswordResult } from "./application/password";
export { signOutEverywhere, updateProfile } from "./application/account";
export type { UpdateProfileResult } from "./application/account";
export {
  changeUserRole,
  getRoleForAdmin,
  getUserForAdmin,
  getUserOverview,
  grantableRoles,
  listRolesForAdmin,
  listUsers,
  OVERVIEW_DAYS,
  setUserStatus,
  USERS_PAGE_SIZE,
} from "./application/user-admin";
export type {
  GrantableRole,
  RoleChangeResult,
  StatusChangeResult,
  UserAdminView,
  UserListFilters,
  UserOverview,
} from "./application/user-admin";
