import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { ROW_STATUSES, type ImportStatus, type ImportSummary, type ImportType, type RowAction, type RowError, type RowMatches, type RowStatus } from "../domain/import";
import type {
  BatchListItem,
  BatchUpdate,
  ColumnMapping,
  ImportBatch,
  ImportOptions,
  ImportRepository,
  ImportRow,
  NewBatch,
  ParsedFile,
  RowOutcome,
  RowVerdict,
} from "../application/ports";

const person = { select: { name: true, email: true } } as const;

const batchSelect = {
  id: true,
  type: true,
  programmeId: true,
  fileName: true,
  fileSha256: true,
  fileSize: true,
  format: true,
  rowCount: true,
  status: true,
  options: true,
  summary: true,
  idempotencyKey: true,
  uploadedBy: person,
  confirmedBy: person,
  confirmedAt: true,
  completedAt: true,
  dataExpiresAt: true,
  dataPurgedAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.ImportBatchSelect;

const rowSelect = {
  id: true,
  rowNumber: true,
  rawData: true,
  normalisedData: true,
  status: true,
  errors: true,
  matches: true,
  action: true,
  targetEntityId: true,
} as const satisfies Prisma.ImportRowSelect;

type BatchRecord = Prisma.ImportBatchGetPayload<{ select: typeof batchSelect }>;
type RowRecord = Prisma.ImportRowGetPayload<{ select: typeof rowSelect }>;

const toBatch = (b: BatchRecord): ImportBatch => ({
  ...b,
  options: (b.options ?? {}) as ImportOptions,
  summary: (b.summary ?? null) as ImportSummary | null,
});

const toRow = (r: RowRecord): ImportRow => ({
  ...r,
  rawData: (r.rawData ?? null) as string[] | null,
  normalisedData: (r.normalisedData ?? null) as Record<string, unknown> | null,
  errors: (r.errors ?? []) as RowError[],
  matches: (r.matches ?? null) as RowMatches | null,
});

/** JSON columns: null is stored as SQL NULL, not as a JSON null. */
const json = (value: unknown) => (value === null || value === undefined ? Prisma.DbNull : (value as Prisma.InputJsonValue));

const statusFilter = (statuses: readonly RowStatus[] | null): Prisma.ImportRowWhereInput =>
  statuses === null ? {} : { status: { in: [...statuses] } };

export class PrismaImportRepository implements ImportRepository {
  constructor(private readonly db: Prisma.TransactionClient) {}

  async create(organisationId: string, batch: NewBatch, mapping: ColumnMapping[], rows: ParsedFile["rows"], actorId: string): Promise<{ id: string }> {
    const { id } = await this.db.importBatch.create({
      data: {
        organisationId,
        type: batch.type,
        programmeId: batch.programmeId,
        fileName: batch.fileName,
        fileSha256: batch.fileSha256,
        fileSize: batch.fileSize,
        format: batch.format,
        rowCount: rows.length,
        options: batch.options as Prisma.InputJsonValue,
        dataExpiresAt: batch.dataExpiresAt,
        uploadedById: actorId,
        columns: { create: mapping },
      },
      select: { id: true },
    });
    await this.db.importRow.createMany({ data: rows.map((r) => ({ batchId: id, rowNumber: r.rowNumber, rawData: r.cells })) });
    return { id };
  }

  async find(organisationId: string, id: string): Promise<ImportBatch | null> {
    const row = await this.db.importBatch.findFirst({ where: { id, organisationId }, select: batchSelect });
    return row && toBatch(row);
  }

  async lock(organisationId: string, id: string): Promise<ImportBatch | null> {
    await this.db.$queryRaw`SELECT id FROM import_batch WHERE id = ${id} AND organisation_id = ${organisationId} FOR UPDATE`;
    return this.find(organisationId, id);
  }

  async setStatus(organisationId: string, id: string, from: readonly ImportStatus[], to: ImportStatus, extra: BatchUpdate = {}): Promise<boolean> {
    const { count } = await this.db.importBatch.updateMany({
      where: { id, organisationId, status: { in: [...from] } },
      data: {
        status: to,
        ...(extra.options && { options: extra.options as Prisma.InputJsonValue }),
        ...(extra.summary && { summary: extra.summary }),
        ...(extra.idempotencyKey && { idempotencyKey: extra.idempotencyKey }),
        ...(extra.confirmedById && { confirmedById: extra.confirmedById }),
        ...(extra.confirmedAt && { confirmedAt: extra.confirmedAt }),
        ...(extra.completedAt && { completedAt: extra.completedAt }),
      },
    });
    return count === 1;
  }

  findSameFile(organisationId: string, sha256: string, excludeId: string) {
    return this.db.importBatch.findMany({
      where: { organisationId, fileSha256: sha256, id: { not: excludeId } },
      select: { id: true, createdAt: true, status: true },
      orderBy: { createdAt: "desc" },
      take: 5,
    });
  }

  count(organisationId: string, types: readonly ImportType[]): Promise<number> {
    return this.db.importBatch.count({ where: { organisationId, type: { in: [...types] } } });
  }

  async list(organisationId: string, types: readonly ImportType[], page: { skip: number; take: number }): Promise<BatchListItem[]> {
    const rows = await this.db.importBatch.findMany({
      where: { organisationId, type: { in: [...types] } },
      select: {
        id: true,
        type: true,
        fileName: true,
        format: true,
        rowCount: true,
        status: true,
        summary: true,
        uploadedBy: person,
        createdAt: true,
        programme: { select: { id: true, code: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...page,
    });
    return rows.map((r) => ({ ...r, summary: (r.summary ?? null) as ImportSummary | null }));
  }

  mapping(batchId: string): Promise<ColumnMapping[]> {
    return this.db.importColumnMapping.findMany({
      where: { batchId },
      select: { columnIndex: true, header: true, targetField: true },
      orderBy: { columnIndex: "asc" },
    });
  }

  async replaceMapping(batchId: string, mapping: ColumnMapping[]): Promise<void> {
    await this.db.importColumnMapping.deleteMany({ where: { batchId } });
    await this.db.importColumnMapping.createMany({ data: mapping.map((m) => ({ ...m, batchId })) });
  }

  async rawRows(batchId: string) {
    const rows = await this.db.importRow.findMany({ where: { batchId }, select: { id: true, rowNumber: true, rawData: true }, orderBy: { rowNumber: "asc" } });
    return rows.map((r) => ({ ...r, rawData: (r.rawData ?? null) as string[] | null }));
  }

  async saveVerdicts(batchId: string, verdicts: readonly RowVerdict[]): Promise<void> {
    if (verdicts.length === 0) return;
    // One statement for up to 1,000 rows. A duplicate starts as SKIP: nothing happens to it unless staff choose.
    const values = verdicts.map(
      (v) => Prisma.sql`(${v.rowNumber}::int, ${v.status}::"ImportRowStatus", ${JSON.stringify(v.errors)}::jsonb,
        ${v.normalisedData === null ? null : JSON.stringify(v.normalisedData)}::jsonb,
        ${v.matches === null ? null : JSON.stringify(v.matches)}::jsonb,
        ${v.status === "DUPLICATE" ? "SKIP" : null}::"ImportRowAction")`,
    );
    await this.db.$executeRaw`
      UPDATE import_row AS r
      SET status = v.status, errors = v.errors, normalised_data = v.normalised, matches = v.matches, action = v.action,
          target_entity_id = NULL, processed_at = NULL
      FROM (VALUES ${Prisma.join(values)}) AS v(row_number, status, errors, normalised, matches, action)
      WHERE r.batch_id = ${batchId} AND r.row_number = v.row_number`;
  }

  async rowCounts(batchId: string): Promise<Record<RowStatus | "UNCHECKED", number>> {
    const groups = await this.db.importRow.groupBy({ by: ["status"], where: { batchId }, _count: { _all: true } });
    const counts = Object.fromEntries([...ROW_STATUSES, "UNCHECKED"].map((s) => [s, 0])) as Record<RowStatus | "UNCHECKED", number>;
    for (const g of groups) counts[g.status ?? "UNCHECKED"] = g._count._all;
    return counts;
  }

  countRows(batchId: string, statuses: readonly RowStatus[] | null): Promise<number> {
    return this.db.importRow.count({ where: { batchId, ...statusFilter(statuses) } });
  }

  async listRows(batchId: string, statuses: readonly RowStatus[] | null, page: { skip: number; take: number }): Promise<ImportRow[]> {
    const rows = await this.db.importRow.findMany({
      where: { batchId, ...statusFilter(statuses) },
      select: rowSelect,
      orderBy: { rowNumber: "asc" },
      ...page,
    });
    return rows.map(toRow);
  }

  async setActions(batchId: string, actions: ReadonlyArray<{ rowId: string; action: RowAction }>): Promise<number> {
    let changed = 0;
    for (const { rowId, action } of actions) {
      const { count } = await this.db.importRow.updateMany({ where: { id: rowId, batchId, status: "DUPLICATE", action: { not: action } }, data: { action } });
      changed += count;
    }
    return changed;
  }

  async pendingRows(batchId: string, take: number): Promise<ImportRow[]> {
    const rows = await this.db.importRow.findMany({
      where: { batchId, status: { in: ["VALID", "DUPLICATE"] }, processedAt: null },
      select: rowSelect,
      orderBy: { rowNumber: "asc" },
      take,
    });
    return rows.map(toRow);
  }

  async saveOutcomes(batchId: string, outcomes: readonly RowOutcome[], at: Date): Promise<void> {
    for (const o of outcomes) {
      await this.db.importRow.updateMany({
        where: { id: o.id, batchId },
        data: { status: o.status, errors: o.errors, targetEntityId: o.targetEntityId, processedAt: at },
      });
    }
  }

  async purgeExpired(now: Date): Promise<number> {
    const expired = await this.db.importBatch.findMany({ where: { dataExpiresAt: { lte: now }, dataPurgedAt: null }, select: { id: true } });
    if (expired.length === 0) return 0;
    const ids = expired.map((b) => b.id);
    await this.db.importRow.updateMany({ where: { batchId: { in: ids } }, data: { rawData: json(null), normalisedData: json(null) } });
    // Duplicate decisions name existing participants only by id and number, so `matches` stays.
    await this.db.importBatch.updateMany({ where: { id: { in: ids } }, data: { dataPurgedAt: now } });
    return ids.length;
  }
}
