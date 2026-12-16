import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { recordAudit } from "@/modules/audit";
import type { IdentityRepositories, IdentityStore } from "../application/ports";
import { PrismaInvitationRepository } from "./prisma-invitations";
import { PrismaOrganisationRepository } from "./prisma-organisations";
import { PrismaRoleRepository } from "./prisma-roles";
import { PrismaEmailVerificationTokenRepository, PrismaPasswordResetTokenRepository } from "./prisma-tokens";
import { PrismaUserRepository } from "./prisma-users";

/** Also used by other modules, to authorise the actor and write audit entries inside their own transaction. */
export function repositoriesFor(tx: Prisma.TransactionClient): IdentityRepositories {
  return {
    users: new PrismaUserRepository(tx),
    emailVerificationTokens: new PrismaEmailVerificationTokenRepository(tx),
    passwordResetTokens: new PrismaPasswordResetTokenRepository(tx),
    invitations: new PrismaInvitationRepository(tx),
    roles: new PrismaRoleRepository(tx),
    organisations: new PrismaOrganisationRepository(tx),
    audit: { record: (event) => recordAudit(tx, event) },
  };
}

export class PrismaIdentityStore implements IdentityStore {
  readonly repositories: IdentityRepositories;

  constructor(private readonly db: PrismaClient) {
    this.repositories = repositoriesFor(db);
  }

  transaction<T>(work: (repos: IdentityRepositories) => Promise<T>): Promise<T> {
    return this.db.$transaction((tx) => work(repositoriesFor(tx)));
  }
}
