import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { identityRepositoriesFor } from "@/modules/identity/server";
import type { ParticipantRepositories, ParticipantStore } from "../application/ports";
import { PrismaParticipantRepository } from "./prisma-participants";

function repositoriesFor(tx: Prisma.TransactionClient): ParticipantRepositories {
  const identity = identityRepositoriesFor(tx);
  return { participants: new PrismaParticipantRepository(tx), identity, audit: identity.audit };
}

export class PrismaParticipantStore implements ParticipantStore {
  readonly repositories: ParticipantRepositories;

  constructor(private readonly db: PrismaClient) {
    this.repositories = repositoriesFor(db);
  }

  transaction<T>(work: (repos: ParticipantRepositories) => Promise<T>): Promise<T> {
    return this.db.$transaction((tx) => work(repositoriesFor(tx)));
  }
}
