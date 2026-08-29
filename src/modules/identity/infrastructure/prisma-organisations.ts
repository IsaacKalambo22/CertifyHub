import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { OrganisationRecord, OrganisationRepository } from "../application/ports";

export class PrismaOrganisationRepository implements OrganisationRepository {
  constructor(private readonly db: Prisma.TransactionClient) {}

  findById(id: string): Promise<OrganisationRecord | null> {
    return this.db.organisation.findUnique({ where: { id }, select: { id: true, name: true, slug: true } });
  }
}
