import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { identityRepositoriesFor } from "@/modules/identity/server";
import type { EnrolmentRepositories, EnrolmentStore } from "../application/ports";
import { PrismaEnrolmentRepository } from "./prisma-enrolments";

function repositoriesFor(tx: Prisma.TransactionClient): EnrolmentRepositories {
  const identity = identityRepositoriesFor(tx);
  return { enrolments: new PrismaEnrolmentRepository(tx), identity, audit: identity.audit };
}

export class PrismaEnrolmentStore implements EnrolmentStore {
  readonly repositories: EnrolmentRepositories;

  constructor(private readonly db: PrismaClient) {
    this.repositories = repositoriesFor(db);
  }

  transaction<T>(work: (repos: EnrolmentRepositories) => Promise<T>): Promise<T> {
    return this.db.$transaction((tx) => work(repositoriesFor(tx)));
  }
}
