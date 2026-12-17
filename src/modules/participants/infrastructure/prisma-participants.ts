import "server-only";
import { Prisma } from "@/generated/prisma/client";
import {
  formatParticipantNumber,
  matchingRules,
  nameKey,
  normaliseName,
  PARTICIPANT_STATUSES,
  phoneTail,
  searchTerms,
  searchText,
  type DuplicateRule,
  type ParticipantStatus,
  type ParticipantValues,
} from "../domain/participant";
import type {
  ParticipantContact,
  ParticipantFilter,
  ParticipantRef,
  ParticipantRepository,
  ParticipantSummary,
  PersonalDetails,
  PossibleDuplicate,
} from "../application/ports";

const summarySelect = {
  id: true,
  participantNumber: true,
  firstName: true,
  middleName: true,
  lastName: true,
  email: true,
  phone: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.ParticipantSelect;

const personalSelect = { gender: true, dateOfBirth: true, nationality: true, address: true } as const satisfies Prisma.ParticipantSelect;
const refSelect = { id: true, participantNumber: true, status: true } as const satisfies Prisma.ParticipantSelect;

/** A DATE column is read and written as midnight UTC, so the calendar date never shifts. */
const toIsoDate = (d: Date | null) => d && d.toISOString().slice(0, 10);
const fromIsoDate = (d: string | null) => (d === null ? null : new Date(`${d}T00:00:00.000Z`));

const SEQUENCE_KEY = "participant";
const MAX_DUPLICATES = 10;

/** `contains` becomes LIKE, which would treat these as wildcards. */
const literal = (value: string) => value.replace(/[\\%_]/g, "\\$&");
const contains = (value: string): Prisma.ParticipantWhereInput => ({ searchText: { contains: literal(value) } });

function whereFor(organisationId: string, f: ParticipantFilter): Prisma.ParticipantWhereInput {
  return {
    organisationId,
    ...(f.statuses && { status: { in: [...f.statuses] } }),
    ...(f.hasEmail !== undefined && { email: f.hasEmail ? { not: null } : null }),
    AND: searchTerms(f.query ?? "").map((t) => ({ OR: [contains(t.raw), ...(t.normalised ? [{ AND: t.normalised.map(contains) }] : [])] })),
  };
}

const columns = (values: ParticipantValues, participantNumber: string) => ({
  firstName: values.firstName,
  middleName: values.middleName,
  lastName: values.lastName,
  email: values.email,
  phone: values.phone,
  gender: values.gender,
  dateOfBirth: fromIsoDate(values.dateOfBirth),
  nationality: values.nationality,
  address: values.address,
  nameKey: nameKey(values.firstName, values.lastName),
  lastNameKey: normaliseName(values.lastName),
  searchText: searchText(values, participantNumber),
});

export class PrismaParticipantRepository implements ParticipantRepository {
  constructor(private readonly db: Prisma.TransactionClient) {}

  count(organisationId: string, filter: ParticipantFilter): Promise<number> {
    return this.db.participant.count({ where: whereFor(organisationId, filter) });
  }

  list(organisationId: string, filter: ParticipantFilter, page: { skip: number; take: number }): Promise<ParticipantSummary[]> {
    return this.db.participant.findMany({
      where: whereFor(organisationId, filter),
      select: summarySelect,
      orderBy: [{ lastNameKey: "asc" }, { nameKey: "asc" }, { id: "asc" }],
      ...page,
    });
  }

  find(organisationId: string, id: string): Promise<ParticipantSummary | null> {
    return this.db.participant.findFirst({ where: { id, organisationId }, select: summarySelect });
  }

  async findPersonalDetails(organisationId: string, id: string): Promise<PersonalDetails | null> {
    const row = await this.db.participant.findFirst({ where: { id, organisationId }, select: personalSelect });
    return row && { ...row, dateOfBirth: toIsoDate(row.dateOfBirth) };
  }

  async lock(organisationId: string, id: string): Promise<(ParticipantSummary & PersonalDetails) | null> {
    await this.db.$queryRaw`SELECT id FROM participant WHERE id = ${id} AND organisation_id = ${organisationId} FOR UPDATE`;
    const row = await this.db.participant.findFirst({ where: { id, organisationId }, select: { ...summarySelect, ...personalSelect } });
    return row && { ...row, dateOfBirth: toIsoDate(row.dateOfBirth) };
  }

  async lockRegistry(organisationId: string): Promise<void> {
    await this.db.$executeRaw`
      INSERT INTO number_sequence (organisation_id, key) VALUES (${organisationId}, ${SEQUENCE_KEY}) ON CONFLICT DO NOTHING`;
    await this.db.$queryRaw`
      SELECT next_value FROM number_sequence WHERE organisation_id = ${organisationId} AND key = ${SEQUENCE_KEY} FOR UPDATE`;
  }

  async allocateNumber(organisationId: string): Promise<string> {
    // One statement: the row stays locked until the transaction ends, so no two transactions can take the same value.
    const [row] = await this.db.$queryRaw<Array<{ value: number }>>`
      INSERT INTO number_sequence (organisation_id, key, next_value) VALUES (${organisationId}, ${SEQUENCE_KEY}, 2)
      ON CONFLICT (organisation_id, key) DO UPDATE SET next_value = number_sequence.next_value + 1
      RETURNING next_value - 1 AS value`;
    return formatParticipantNumber(row.value);
  }

  findByEmail(organisationId: string, email: string): Promise<ParticipantRef | null> {
    return this.db.participant.findFirst({ where: { organisationId, email: email.toLowerCase() }, select: refSelect });
  }

  findByEmails(organisationId: string, emails: readonly string[]): Promise<ParticipantContact[]> {
    if (emails.length === 0) return Promise.resolve([]);
    return this.db.participant.findMany({ where: { organisationId, email: { in: [...emails] } }, select: { ...refSelect, email: true } });
  }

  findByNumbers(organisationId: string, numbers: readonly string[]): Promise<ParticipantContact[]> {
    if (numbers.length === 0) return Promise.resolve([]);
    return this.db.participant.findMany({
      where: { organisationId, participantNumber: { in: [...numbers] } },
      select: { ...refSelect, email: true },
    });
  }

  async findPossibleDuplicates(
    organisationId: string,
    values: ParticipantValues,
    rules: readonly DuplicateRule[],
    excludeId?: string,
  ): Promise<PossibleDuplicate[]> {
    const or: Prisma.ParticipantWhereInput[] = [];
    if (rules.includes("NAME_AND_DATE_OF_BIRTH") && values.dateOfBirth) {
      const names = [nameKey(values.firstName, values.lastName), nameKey(values.lastName, values.firstName)];
      or.push({ dateOfBirth: fromIsoDate(values.dateOfBirth), nameKey: { in: names } });
    }
    if (rules.includes("LAST_NAME_AND_PHONE") && values.phone) {
      or.push({ lastNameKey: normaliseName(values.lastName), phone: { endsWith: phoneTail(values.phone) } });
    }
    if (or.length === 0) return [];
    const rows = await this.db.participant.findMany({
      where: { organisationId, ...(excludeId && { id: { not: excludeId } }), OR: or },
      select: { ...refSelect, firstName: true, middleName: true, lastName: true, phone: true, dateOfBirth: true },
      orderBy: { participantNumber: "asc" },
      take: 50,
    });
    // The domain decides; the query only narrows. Neither the phone nor the birth date leaves this method.
    return rows
      .map(({ phone, dateOfBirth, ...row }) => ({
        ...row,
        rules: matchingRules(values, { ...row, phone, dateOfBirth: toIsoDate(dateOfBirth) }, rules),
      }))
      .filter((m) => m.rules.length > 0)
      .slice(0, MAX_DUPLICATES);
  }

  create(organisationId: string, participantNumber: string, values: ParticipantValues, actorId: string): Promise<{ id: string }> {
    return this.db.participant.create({
      data: { ...columns(values, participantNumber), organisationId, participantNumber, createdById: actorId, updatedById: actorId },
      select: { id: true },
    });
  }

  async update(
    organisationId: string,
    current: { id: string; participantNumber: string },
    values: ParticipantValues,
    actorId: string,
  ): Promise<void> {
    await this.change(organisationId, current.id, { ...columns(values, current.participantNumber), updatedById: actorId });
  }

  async setStatus(organisationId: string, id: string, status: ParticipantStatus, actorId: string): Promise<void> {
    await this.change(organisationId, id, { status, updatedById: actorId });
  }

  private async change(organisationId: string, id: string, data: Prisma.ParticipantUncheckedUpdateManyInput): Promise<void> {
    const { count } = await this.db.participant.updateMany({ where: { id, organisationId }, data });
    if (count !== 1) throw new Error("Participant not found in this organisation");
  }

  async statusCounts(organisationId: string): Promise<Record<ParticipantStatus, number>> {
    const rows = await this.db.participant.groupBy({ by: ["status"], where: { organisationId }, _count: { _all: true } });
    return Object.fromEntries(
      PARTICIPANT_STATUSES.map((s) => [s, rows.find((r) => r.status === s)?._count._all ?? 0]),
    ) as Record<ParticipantStatus, number>;
  }

  countCreatedSince(organisationId: string, since: Date): Promise<number> {
    return this.db.participant.count({ where: { organisationId, createdAt: { gte: since } } });
  }
}
