import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { InvitationRecord, InvitationRepository } from "../application/ports";

type Tx = Prisma.TransactionClient;

// tokenHash is deliberately never selected back out of the database.
const invitationSelect = {
  id: true,
  organisationId: true,
  userId: true,
  email: true,
  invitedById: true,
  status: true,
  expiresAt: true,
  acceptedAt: true,
  createdAt: true,
} as const satisfies Prisma.InvitationSelect;

export class PrismaInvitationRepository implements InvitationRepository {
  constructor(private readonly db: Tx) {}

  async create(input: {
    organisationId: string;
    userId: string;
    email: string;
    tokenHash: string;
    invitedById: string | null;
    expiresAt: Date;
  }): Promise<InvitationRecord> {
    await this.revokePendingForUser(input.organisationId, input.userId);
    return this.db.invitation.create({ data: input, select: invitationSelect });
  }

  async consume(tokenHash: string, now: Date): Promise<InvitationRecord | null> {
    const { count } = await this.db.invitation.updateMany({
      where: { tokenHash, status: "PENDING", expiresAt: { gt: now } },
      data: { status: "ACCEPTED", acceptedAt: now },
    });
    if (count !== 1) return null;
    return this.db.invitation.findUnique({ where: { tokenHash }, select: invitationSelect });
  }

  findUsableByTokenHash(tokenHash: string, now: Date): Promise<InvitationRecord | null> {
    return this.db.invitation.findFirst({
      where: { tokenHash, status: "PENDING", expiresAt: { gt: now } },
      select: invitationSelect,
    });
  }

  findLatestPending(organisationId: string, userId: string): Promise<InvitationRecord | null> {
    return this.db.invitation.findFirst({
      where: { organisationId, userId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
      select: invitationSelect,
    });
  }

  findById(organisationId: string, invitationId: string): Promise<InvitationRecord | null> {
    return this.db.invitation.findFirst({ where: { id: invitationId, organisationId }, select: invitationSelect });
  }

  async revoke(organisationId: string, invitationId: string): Promise<boolean> {
    const { count } = await this.db.invitation.updateMany({
      where: { id: invitationId, organisationId, status: "PENDING" },
      data: { status: "REVOKED" },
    });
    return count === 1;
  }

  async revokePendingForUser(organisationId: string, userId: string): Promise<number> {
    const { count } = await this.db.invitation.updateMany({
      where: { organisationId, userId, status: "PENDING" },
      data: { status: "REVOKED" },
    });
    return count;
  }

  async idsForUser(organisationId: string, userId: string): Promise<string[]> {
    const rows = await this.db.invitation.findMany({
      where: { organisationId, userId },
      orderBy: { createdAt: "desc" },
      select: { id: true },
      take: 100,
    });
    return rows.map((row) => row.id);
  }

  async pendingCounts(organisationId: string, now: Date, soon: Date) {
    const pending = { organisationId, status: "PENDING", user: { status: "INVITED" } } as const;
    const [usable, expiringSoon, expired] = await Promise.all([
      this.db.invitation.count({ where: { ...pending, expiresAt: { gt: now } } }),
      this.db.invitation.count({ where: { ...pending, expiresAt: { gt: now, lte: soon } } }),
      this.db.invitation.count({ where: { ...pending, expiresAt: { lte: now } } }),
    ]);
    return { usable, expiringSoon, expired };
  }

  listPending(organisationId: string): Promise<InvitationRecord[]> {
    return this.db.invitation.findMany({
      where: { organisationId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
      select: invitationSelect,
    });
  }
}
