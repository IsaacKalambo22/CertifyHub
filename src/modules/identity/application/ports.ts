/**
 * Repository interfaces for the identity module. Use cases depend on these,
 * never on Prisma; src/modules/identity/infrastructure implements them.
 *
 * Organisation scoping: every method that touches organisation-owned data
 * (invitations, role assignments) takes the organisationId explicitly. Use
 * cases pass the actor's organisation, never a client-supplied one.
 */
import type { AuditEvent } from "@/modules/audit";

export type UserStatus = "ACTIVE" | "INVITED" | "DISABLED";

export type UserRecord = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  name: string | null;
  emailVerified: Date | null;
  status: UserStatus;
  passwordHash: string | null;
  sessionVersion: number;
};

export type NewUser = {
  email: string;
  firstName: string;
  lastName: string;
  status: UserStatus;
  passwordHash?: string | null;
  emailVerified?: Date | null;
};

/** A row in the administrators' user list. */
export type UserSummary = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: UserStatus;
  emailVerified: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  roleKeys: string[];
};

export type UserSearch = {
  query?: string;
  roleKey?: string;
  status?: UserStatus;
  skip: number;
  take: number;
};

export interface UserRepository {
  /**
   * Members of the organisation (a role there, or an invitation from it),
   * filtered and paginated, newest first. Role keys are those held in this organisation.
   */
  search(organisationId: string, search: UserSearch): Promise<{ items: UserSummary[]; total: number }>;
  /** The member's summary, or null when the user is not a member of the organisation. */
  findMember(organisationId: string, userId: string): Promise<UserSummary | null>;
  /** Members by status, and how many ACTIVE ones haven't verified their email. */
  statusCounts(organisationId: string): Promise<Record<UserStatus, number> & { unverified: number }>;
  /** Members created per UTC day ("YYYY-MM-DD") since a date. Days without any are absent. */
  createdPerDay(organisationId: string, since: Date): Promise<Record<string, number>>;
  findById(id: string): Promise<UserRecord | null>;
  /** Exact match on the stored (lower-cased) email. */
  findByEmail(email: string): Promise<UserRecord | null>;
  /** Also sets the display `name` to "firstName lastName". Throws EmailInUseError on a duplicate email. */
  create(input: NewUser): Promise<UserRecord>;
  updateName(id: string, name: { firstName: string; lastName: string }): Promise<void>;
  /** Changing status always increments sessionVersion, ending every session. */
  setStatus(id: string, status: UserStatus): Promise<void>;
  /** Sets the hash and increments sessionVersion, ending every session (including the current one). */
  setPassword(id: string, passwordHash: string): Promise<void>;
  markEmailVerified(id: string, at: Date): Promise<void>;
  recordLogin(id: string, at: Date): Promise<void>;
  incrementSessionVersion(id: string): Promise<void>;
  /** Row-locks the users (SELECT … FOR UPDATE) in id order, so concurrent callers cannot deadlock. Transaction only. */
  lockForUpdate(ids: readonly string[]): Promise<void>;
}

export type TokenIssue = { userId: string; tokenHash: string; expiresAt: Date };

export interface EmailVerificationTokenRepository {
  /** Invalidates the user's unused codes, then stores the new one: only the newest code works. */
  issue(input: TokenIssue & { email: string; codeHash: string }): Promise<void>;
  /** A pending registration without a code, for an address that already has an account. Leaves real codes alone. */
  issueDecoy(input: TokenIssue & { email: string }): Promise<void>;
  /** What the registering browser's token stands for, whether or not its code was replaced or has expired. */
  findPending(tokenHash: string, issuedAfter: Date): Promise<{ id: string; userId: string; email: string; hasCode: boolean } | null>;
  /**
   * Counts one attempt against the user's usable code and returns it, row-locked
   * until the transaction ends. Empty when it is used, expired or out of attempts.
   */
  countAttempt(userId: string, now: Date, maxAttempts: number): Promise<Array<{ email: string; tokenHash: string; codeHash: string }>>;
  invalidateActive(userId: string, now: Date): Promise<number>;
}

export interface PasswordResetTokenRepository {
  issue(input: TokenIssue): Promise<void>;
  /** The owner of an unused, unexpired token, without consuming it (for showing the reset page). */
  findUsable(tokenHash: string, now: Date): Promise<{ userId: string } | null>;
  consume(tokenHash: string, now: Date): Promise<{ userId: string } | null>;
  invalidateActive(userId: string, now: Date): Promise<number>;
}

export type InvitationRecord = {
  id: string;
  organisationId: string;
  userId: string;
  email: string;
  invitedById: string | null;
  status: "PENDING" | "ACCEPTED" | "REVOKED";
  expiresAt: Date;
  acceptedAt: Date | null;
  createdAt: Date;
};

export interface InvitationRepository {
  /** Revokes the user's pending invitations in this organisation, then creates the new one. */
  create(input: {
    organisationId: string;
    userId: string;
    email: string;
    tokenHash: string;
    invitedById: string | null;
    expiresAt: Date;
  }): Promise<InvitationRecord>;
  /** Atomically PENDING → ACCEPTED when unexpired. Null if missing, not pending, expired, or lost a race. */
  consume(tokenHash: string, now: Date): Promise<InvitationRecord | null>;
  /** A PENDING, unexpired invitation by token hash, without consuming it (for showing the accept page). */
  findUsableByTokenHash(tokenHash: string, now: Date): Promise<InvitationRecord | null>;
  findLatestPending(organisationId: string, userId: string): Promise<InvitationRecord | null>;
  findById(organisationId: string, invitationId: string): Promise<InvitationRecord | null>;
  /** Revokes one pending invitation in the organisation. False if not found there or not pending. */
  revoke(organisationId: string, invitationId: string): Promise<boolean>;
  revokePendingForUser(organisationId: string, userId: string): Promise<number>;
  /** Ids of every invitation (any status) this organisation sent to the user, newest first. */
  idsForUser(organisationId: string, userId: string): Promise<string[]>;
  /** Invitations still waiting for an answer: usable ones, those of them expiring before `soon`, and expired ones. */
  pendingCounts(organisationId: string, now: Date, soon: Date): Promise<{ usable: number; expiringSoon: number; expired: number }>;
  listPending(organisationId: string): Promise<InvitationRecord[]>;
}

export type RoleRecord = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
};

export interface RoleRepository {
  list(): Promise<RoleRecord[]>;
  findByKey(key: string): Promise<RoleRecord | null>;
  /** Role keys the user holds in the organisation. */
  roleKeysOf(userId: string, organisationId: string): Promise<string[]>;
  /** Effective permissions in the organisation, read fresh (use inside the transaction that acts on them). */
  permissionsOf(userId: string, organisationId: string): Promise<Set<string>>;
  /** Idempotent. Returns false when the assignment already existed. */
  assign(userId: string, roleId: string, organisationId: string): Promise<boolean>;
  /** Returns false when there was nothing to revoke. */
  revoke(userId: string, roleId: string, organisationId: string): Promise<boolean>;
  /**
   * Row-locks the role (SELECT … FOR UPDATE). Every change that can reduce the
   * number of active holders of a role (revoke, disable) must take this lock
   * first, so the "last active SUPER_ADMIN" check cannot race. Transaction only.
   */
  lockRole(roleKey: string): Promise<void>;
  /** Number of members holding each role in the organisation (all statuses). */
  memberCounts(organisationId: string): Promise<Record<string, number>>;
  /** Users holding the role in the organisation. */
  members(roleKey: string, organisationId: string): Promise<Array<{ id: string; email: string; name: string | null; status: UserStatus }>>;
  /** ACTIVE users holding the role in the organisation. */
  countActiveHolders(roleKey: string, organisationId: string): Promise<number>;
}

export type OrganisationRecord = { id: string; name: string; slug: string };

export interface OrganisationRepository {
  findById(id: string): Promise<OrganisationRecord | null>;
}

export type AuditRecorder = { record(event: AuditEvent): Promise<void> };

export type IdentityRepositories = {
  users: UserRepository;
  emailVerificationTokens: EmailVerificationTokenRepository;
  passwordResetTokens: PasswordResetTokenRepository;
  invitations: InvitationRepository;
  roles: RoleRepository;
  organisations: OrganisationRepository;
  /** Writes in the same transaction as the repositories above. */
  audit: AuditRecorder;
};

export interface IdentityStore {
  /** Repositories outside a transaction (reads, single-statement writes). */
  readonly repositories: IdentityRepositories;
  /**
   * Runs `work` in one database transaction. Everything written through the
   * given repositories, audit entries included, commits or rolls back together.
   */
  transaction<T>(work: (repos: IdentityRepositories) => Promise<T>): Promise<T>;
}
