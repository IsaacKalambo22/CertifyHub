import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { identityRepositoriesFor } from "@/modules/identity/server";
import type { ProgrammeRepositories, ProgrammeStore } from "../application/ports";
import { PrismaProgrammeRepository } from "./prisma-programmes";

function repositoriesFor(tx: Prisma.TransactionClient): ProgrammeRepositories {
  const identity = identityRepositoriesFor(tx);
  return { programmes: new PrismaProgrammeRepository(tx), identity, audit: identity.audit };
}

export class PrismaProgrammeStore implements ProgrammeStore {
  readonly repositories: ProgrammeRepositories;

  constructor(private readonly db: PrismaClient) {
    this.repositories = repositoriesFor(db);
  }

  transaction<T>(work: (repos: ProgrammeRepositories) => Promise<T>): Promise<T> {
    return this.db.$transaction((tx) => work(repositoriesFor(tx)));
  }
}
