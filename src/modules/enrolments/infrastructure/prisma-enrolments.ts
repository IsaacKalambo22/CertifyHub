import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { ACTIVE_ENROLMENT_STATUSES, ENROLMENT_STATUSES, formatEnrolmentNumber, type EnrolmentStatus } from "../domain/enrolment";
import type {
  Enrolment,
  EnrolmentRepository,
  HistoryRow,
  NewEnrolment,
  ParticipantEnrolment,
  ParticipantName,
  ParticipantRef,
  ProgrammeEnrolment,
  ProgrammeRef,
} from "../application/ports";

const enrolmentSelect = {
  id: true,
  enrolmentNumber: true,
  participantId: true,
  programmeId: true,
  source: true,
  status: true,
  registeredAt: true,
  completedAt: true,
  updatedAt: true,
} as const satisfies Prisma.EnrolmentSelect;

const programmeSelect = { id: true, code: true, title: true, status: true, capacity: true } as const satisfies Prisma.ProgrammeSelect;
const participantSelect = {
  id: true,
  participantNumber: true,
  status: true,
  firstName: true,
  middleName: true,
  lastName: true,
} as const satisfies Prisma.ParticipantSelect;

const SEQUENCE_KEY = "enrolment";

const zeroCounts = (rows: Array<{ status: EnrolmentStatus; _count: { _all: number } }>) =>
  Object.fromEntries(ENROLMENT_STATUSES.map((s) => [s, rows.find((r) => r.status === s)?._count._all ?? 0])) as Record<EnrolmentStatus, number>;

export class PrismaEnrolmentRepository implements EnrolmentRepository {
  constructor(private readonly db: Prisma.TransactionClient) {}

  async lockProgramme(organisationId: string, programmeId: string): Promise<ProgrammeRef | null> {
    await this.db.$queryRaw`SELECT id FROM programme WHERE id = ${programmeId} AND organisation_id = ${organisationId} FOR UPDATE`;
    return this.findProgramme(organisationId, programmeId);
  }

  countActive(organisationId: string, programmeId: string): Promise<number> {
    return this.db.enrolment.count({ where: { organisationId, programmeId, status: { in: [...ACTIVE_ENROLMENT_STATUSES] } } });
  }

  async lockParticipants(organisationId: string, ids: readonly string[]): Promise<ParticipantRef[]> {
    if (ids.length === 0) return [];
    // Shared locks in id order: an archive or deactivation waits until this enrolment is committed, and two bulk enrolments can't deadlock.
    await this.db.$queryRaw`
      SELECT id FROM participant WHERE organisation_id = ${organisationId} AND id = ANY(${[...ids]}::text[]) ORDER BY id FOR SHARE`;
    return this.db.participant.findMany({ where: { organisationId, id: { in: [...ids] } }, select: { id: true, participantNumber: true, status: true } });
  }

  async activeParticipantIds(organisationId: string, programmeId: string, participantIds: readonly string[]): Promise<Set<string>> {
    if (participantIds.length === 0) return new Set();
    const rows = await this.db.enrolment.findMany({
      where: { organisationId, programmeId, participantId: { in: [...participantIds] }, status: { in: [...ACTIVE_ENROLMENT_STATUSES] } },
      select: { participantId: true },
    });
    return new Set(rows.map((r) => r.participantId));
  }

  async allocateNumber(organisationId: string): Promise<string> {
    // One statement: the counter row stays locked until the transaction ends, so no two enrolments get the same number.
    const [row] = await this.db.$queryRaw<Array<{ value: number }>>`
      INSERT INTO number_sequence (organisation_id, key, next_value) VALUES (${organisationId}, ${SEQUENCE_KEY}, 2)
      ON CONFLICT (organisation_id, key) DO UPDATE SET next_value = number_sequence.next_value + 1
      RETURNING next_value - 1 AS value`;
    return formatEnrolmentNumber(row.value);
  }

  create(organisationId: string, e: NewEnrolment, actorId: string): Promise<{ id: string }> {
    return this.db.enrolment.create({
      data: {
        organisationId,
        enrolmentNumber: e.enrolmentNumber,
        participantId: e.participantId,
        programmeId: e.programmeId,
        source: e.source,
        status: e.status,
        importBatchId: e.importBatchId ?? null,
        createdById: actorId,
        updatedById: actorId,
        history: { create: { newStatus: e.status, changedById: actorId } },
      },
      select: { id: true },
    });
  }

  find(organisationId: string, id: string): Promise<Enrolment | null> {
    return this.db.enrolment.findFirst({ where: { id, organisationId }, select: enrolmentSelect });
  }

  async lock(organisationId: string, id: string): Promise<Enrolment | null> {
    await this.db.$queryRaw`SELECT id FROM enrolment WHERE id = ${id} AND organisation_id = ${organisationId} FOR UPDATE`;
    return this.find(organisationId, id);
  }

  async setStatus(
    organisationId: string,
    current: Pick<Enrolment, "id" | "status">,
    to: EnrolmentStatus,
    change: { actorId: string; reason: string | null; at: Date },
  ): Promise<void> {
    const { count } = await this.db.enrolment.updateMany({
      where: { id: current.id, organisationId, status: current.status },
      data: { status: to, updatedById: change.actorId, ...(to === "COMPLETED" && { completedAt: change.at }) },
    });
    if (count !== 1) throw new Error("Enrolment not found in this organisation, or its status moved");
    // History is timed by the database, like the enrolment's own timestamps, so its order never depends on two clocks.
    await this.db.enrolmentHistory.create({
      data: { enrolmentId: current.id, previousStatus: current.status, newStatus: to, reason: change.reason, changedById: change.actorId },
    });
  }

  countForProgramme(organisationId: string, programmeId: string, statuses: readonly EnrolmentStatus[]): Promise<number> {
    return this.db.enrolment.count({ where: { organisationId, programmeId, status: { in: [...statuses] } } });
  }

  listForProgramme(
    organisationId: string,
    programmeId: string,
    statuses: readonly EnrolmentStatus[],
    page: { skip: number; take: number },
  ): Promise<ProgrammeEnrolment[]> {
    return this.db.enrolment.findMany({
      where: { organisationId, programmeId, status: { in: [...statuses] } },
      select: { ...enrolmentSelect, participant: { select: participantSelect } },
      orderBy: [{ participant: { lastNameKey: "asc" } }, { participant: { participantNumber: "asc" } }, { enrolmentNumber: "asc" }],
      ...page,
    });
  }

  listForParticipant(organisationId: string, participantId: string): Promise<ParticipantEnrolment[]> {
    return this.db.enrolment.findMany({
      where: { organisationId, participantId },
      select: { ...enrolmentSelect, programme: { select: { id: true, code: true, title: true, status: true } } },
      orderBy: [{ registeredAt: "desc" }, { enrolmentNumber: "desc" }],
    });
  }

  async programmeStatusCounts(organisationId: string, programmeId: string): Promise<Record<EnrolmentStatus, number>> {
    const rows = await this.db.enrolment.groupBy({ by: ["status"], where: { organisationId, programmeId }, _count: { _all: true } });
    return zeroCounts(rows);
  }

  async history(organisationId: string, enrolmentId: string): Promise<HistoryRow[]> {
    return this.db.enrolmentHistory.findMany({
      where: { enrolmentId, enrolment: { organisationId } },
      select: { id: true, previousStatus: true, newStatus: true, reason: true, changedAt: true, changedBy: { select: { name: true, email: true } } },
      orderBy: [{ changedAt: "desc" }, { id: "desc" }],
    });
  }

  findProgramme(organisationId: string, programmeId: string): Promise<ProgrammeRef | null> {
    return this.db.programme.findFirst({ where: { id: programmeId, organisationId }, select: programmeSelect });
  }

  findParticipant(organisationId: string, participantId: string): Promise<ParticipantName | null> {
    return this.db.participant.findFirst({ where: { id: participantId, organisationId }, select: participantSelect });
  }

  async statusCounts(organisationId: string): Promise<Record<EnrolmentStatus, number>> {
    const rows = await this.db.enrolment.groupBy({ by: ["status"], where: { organisationId }, _count: { _all: true } });
    return zeroCounts(rows);
  }
}
