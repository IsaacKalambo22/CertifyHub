import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { PROGRAMME_STATUSES, type ProgrammeStatus, type ProgrammeValues } from "../domain/programme";
import type { Programme, ProgrammeFilter, ProgrammeRepository, ProgrammeSummary } from "../application/ports";

const programmeSelect = {
  id: true,
  code: true,
  title: true,
  description: true,
  provider: true,
  startDate: true,
  endDate: true,
  registrationDeadline: true,
  completionDate: true,
  capacity: true,
  deliveryMode: true,
  location: true,
  selfEnrolmentEnabled: true,
  certificateValidityMonths: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  grading: { select: { mode: true, minimumScore: true, maximumScore: true, passingScore: true, decimalPlaces: true } },
} as const satisfies Prisma.ProgrammeSelect;

const summarySelect = {
  id: true,
  code: true,
  title: true,
  provider: true,
  startDate: true,
  endDate: true,
  deliveryMode: true,
  selfEnrolmentEnabled: true,
  status: true,
  updatedAt: true,
} as const satisfies Prisma.ProgrammeSelect;

/** A DATE column is read and written as midnight UTC, so the calendar date never shifts. */
const toIsoDate = (d: Date | null) => d && d.toISOString().slice(0, 10);
const fromIsoDate = (d: string | null) => (d === null ? null : new Date(`${d}T00:00:00.000Z`));
const toScore = (d: Prisma.Decimal | null) => (d === null ? null : d.toNumber());
const fromScore = (n: number | null) => (n === null ? null : n.toFixed(2));

type Row = Prisma.ProgrammeGetPayload<{ select: typeof programmeSelect }>;

function toProgramme({ grading, ...row }: Row): Programme {
  // Every programme is created with its grading in the same transaction.
  if (!grading) throw new Error("Programme without grading");
  return {
    ...row,
    startDate: toIsoDate(row.startDate),
    endDate: toIsoDate(row.endDate),
    registrationDeadline: toIsoDate(row.registrationDeadline),
    completionDate: toIsoDate(row.completionDate),
    gradingMode: grading.mode,
    minimumScore: toScore(grading.minimumScore),
    maximumScore: toScore(grading.maximumScore),
    passingScore: toScore(grading.passingScore),
    decimalPlaces: grading.decimalPlaces,
  };
}

const columns = (v: ProgrammeValues) => ({
  code: v.code,
  title: v.title,
  description: v.description,
  provider: v.provider,
  startDate: fromIsoDate(v.startDate),
  endDate: fromIsoDate(v.endDate),
  registrationDeadline: fromIsoDate(v.registrationDeadline),
  capacity: v.capacity,
  deliveryMode: v.deliveryMode,
  location: v.location,
  selfEnrolmentEnabled: v.selfEnrolmentEnabled,
  certificateValidityMonths: v.certificateValidityMonths,
});

const gradingColumns = (v: ProgrammeValues) => ({
  mode: v.gradingMode,
  minimumScore: fromScore(v.minimumScore),
  maximumScore: fromScore(v.maximumScore),
  passingScore: fromScore(v.passingScore),
  decimalPlaces: v.decimalPlaces,
});

/** `contains` becomes ILIKE, which would treat these as wildcards. */
const literal = (value: string) => value.replace(/[\\%_]/g, "\\$&");

function whereFor(organisationId: string, f: ProgrammeFilter): Prisma.ProgrammeWhereInput {
  const query = f.query?.replace(/\p{Cc}/gu, " ").trim().slice(0, 100);
  const matching = query && { contains: literal(query), mode: "insensitive" as const };
  return {
    organisationId,
    ...(f.statuses && { status: { in: [...f.statuses] } }),
    ...(matching && { OR: [{ code: matching }, { title: matching }] }),
  };
}

export class PrismaProgrammeRepository implements ProgrammeRepository {
  constructor(private readonly db: Prisma.TransactionClient) {}

  count(organisationId: string, filter: ProgrammeFilter): Promise<number> {
    return this.db.programme.count({ where: whereFor(organisationId, filter) });
  }

  async list(organisationId: string, filter: ProgrammeFilter, page: { skip: number; take: number }): Promise<ProgrammeSummary[]> {
    const rows = await this.db.programme.findMany({
      where: whereFor(organisationId, filter),
      select: summarySelect,
      orderBy: [{ startDate: { sort: "desc", nulls: "first" } }, { code: "asc" }],
      ...page,
    });
    return rows.map((r) => ({ ...r, startDate: toIsoDate(r.startDate), endDate: toIsoDate(r.endDate) }));
  }

  async find(organisationId: string, id: string): Promise<Programme | null> {
    const row = await this.db.programme.findFirst({ where: { id, organisationId }, select: programmeSelect });
    return row && toProgramme(row);
  }

  async lock(organisationId: string, id: string): Promise<Programme | null> {
    await this.db.$queryRaw`SELECT id FROM programme WHERE id = ${id} AND organisation_id = ${organisationId} FOR UPDATE`;
    return this.find(organisationId, id);
  }

  async lockCodes(organisationId: string): Promise<void> {
    // A transaction-level advisory lock: released at commit or rollback, and only ever taken here.
    await this.db.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`programme-code:${organisationId}`}, 0))`;
  }

  async findIdByCode(organisationId: string, code: string): Promise<string | null> {
    const row = await this.db.programme.findFirst({ where: { organisationId, code }, select: { id: true } });
    return row?.id ?? null;
  }

  create(organisationId: string, values: ProgrammeValues, actorId: string): Promise<{ id: string }> {
    return this.db.programme.create({
      data: {
        ...columns(values),
        organisationId,
        createdById: actorId,
        updatedById: actorId,
        grading: { create: gradingColumns(values) },
      },
      select: { id: true },
    });
  }

  async update(organisationId: string, id: string, values: ProgrammeValues, actorId: string): Promise<void> {
    await this.change(organisationId, id, { ...columns(values), updatedById: actorId });
    await this.db.programmeGrading.update({ where: { programmeId: id }, data: gradingColumns(values) });
  }

  async setStatus(organisationId: string, id: string, status: ProgrammeStatus, actorId: string, completionDate?: string): Promise<void> {
    await this.change(organisationId, id, { status, updatedById: actorId, ...(completionDate && { completionDate: fromIsoDate(completionDate) }) });
  }

  countEnrolments(organisationId: string, id: string): Promise<number> {
    return this.db.enrolment.count({ where: { organisationId, programmeId: id } });
  }

  async startEnrolments(organisationId: string, id: string, actorId: string): Promise<number> {
    // The one place outside the enrolments module that changes enrolments: ENROLLED → IN_PROGRESS is
    // an allowed step there too (ENROLMENT_ACTIONS.start), taken here for all of them at once.
    return this.db.$executeRaw`
      WITH started AS (
        UPDATE enrolment SET status = 'IN_PROGRESS', updated_by_id = ${actorId}, updated_at = now()
        WHERE organisation_id = ${organisationId} AND programme_id = ${id} AND status = 'ENROLLED'
        RETURNING id
      )
      INSERT INTO enrolment_history (id, enrolment_id, previous_status, new_status, reason, changed_by_id)
      SELECT gen_random_uuid()::text, started.id, 'ENROLLED', 'IN_PROGRESS', 'The programme started.', ${actorId} FROM started`;
  }

  async delete(organisationId: string, id: string): Promise<void> {
    // The grading goes with it (ON DELETE CASCADE).
    const { count } = await this.db.programme.deleteMany({ where: { id, organisationId } });
    if (count !== 1) throw new Error("Programme not found in this organisation");
  }

  private async change(organisationId: string, id: string, data: Prisma.ProgrammeUncheckedUpdateManyInput): Promise<void> {
    const { count } = await this.db.programme.updateMany({ where: { id, organisationId }, data });
    if (count !== 1) throw new Error("Programme not found in this organisation");
  }

  async statusCounts(organisationId: string): Promise<Record<ProgrammeStatus, number>> {
    const rows = await this.db.programme.groupBy({ by: ["status"], where: { organisationId }, _count: { _all: true } });
    return Object.fromEntries(
      PROGRAMME_STATUSES.map((s) => [s, rows.find((r) => r.status === s)?._count._all ?? 0]),
    ) as Record<ProgrammeStatus, number>;
  }

  countDueToStart(organisationId: string, today: string): Promise<number> {
    return this.db.programme.count({ where: { organisationId, status: "PUBLISHED", startDate: { lte: fromIsoDate(today)! } } });
  }
}
