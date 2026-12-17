import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { PrismaEnrolmentRepository } from "@/modules/enrolments/server";
import { identityRepositoriesFor } from "@/modules/identity/server";
import { PrismaParticipantRepository } from "@/modules/participants/server";
import type { ImportRepositories, ImportStore } from "../application/ports";
import { PrismaImportRepository } from "./prisma-imports";

function repositoriesFor(tx: Prisma.TransactionClient): ImportRepositories {
  const identity = identityRepositoriesFor(tx);
  return {
    imports: new PrismaImportRepository(tx),
    participants: new PrismaParticipantRepository(tx),
    enrolments: new PrismaEnrolmentRepository(tx),
    identity,
    audit: identity.audit,
  };
}

export class PrismaImportStore implements ImportStore {
  readonly repositories: ImportRepositories;

  constructor(private readonly db: PrismaClient) {
    this.repositories = repositoriesFor(db);
  }

  transaction<T>(work: (repos: ImportRepositories) => Promise<T>, options: { timeoutMs?: number } = {}): Promise<T> {
    return this.db.$transaction((tx) => work(repositoriesFor(tx)), options.timeoutMs ? { timeout: options.timeoutMs, maxWait: 10_000 } : undefined);
  }
}
