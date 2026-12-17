import { ForbiddenError } from "@/lib/errors";
import { authoriseActor, type ActorRef } from "@/modules/identity/server";
import { isPersonalField } from "@/modules/participants";
import { csvLine } from "../domain/csv";
import {
  importTypesFor,
  isRecordId,
  type FieldDefinition,
  type ImportType,
  type RowError,
  type RowStatus,
} from "../domain/import";
import { STALE_RUN_MS } from "./commands";
import { definitionFor } from "./definitions";
import type { BatchListItem, ColumnMapping, ImportBatch, ImportDeps, ImportRepositories, ImportRow } from "./ports";

export const IMPORTS_PAGE_SIZE = 25;
export const IMPORT_ROWS_PAGE_SIZE = 50;

/** The actor's permissions, if they may work with this import type. */
async function authoriseType(r: Pick<ImportRepositories, "identity">, actor: ActorRef, type: ImportType) {
  const [first, ...rest] = definitionFor(type).permissions;
  const permissions = await authoriseActor(r.identity, actor, first);
  for (const needed of rest) if (!permissions.has(needed)) throw new ForbiddenError(needed);
  return permissions;
}

export type ImportList = { items: BatchListItem[]; total: number; page: number; pageCount: number; types: ImportType[] };

/** Batches of the types the actor may run, newest first. */
export async function listImports(deps: ImportDeps, actor: ActorRef, input: { page?: number }): Promise<ImportList> {
  const r = deps.store.repositories;
  const user = await r.identity.users.findById(actor.userId);
  if (!user || user.status !== "ACTIVE" || !user.emailVerified) throw new ForbiddenError();
  const types = importTypesFor(await r.identity.roles.permissionsOf(actor.userId, actor.organisationId));
  if (types.length === 0) throw new ForbiddenError("participants.import");
  const total = await r.imports.count(actor.organisationId, types);
  const pageCount = Math.max(1, Math.ceil(total / IMPORTS_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(input.page ?? 1)), pageCount);
  const items = await r.imports.list(actor.organisationId, types, { skip: (page - 1) * IMPORTS_PAGE_SIZE, take: IMPORTS_PAGE_SIZE });
  return { items, total, page, pageCount, types };
}

export type ImportView = {
  batch: ImportBatch;
  programme: { id: string; code: string; title: string; status: string } | null;
  fields: readonly FieldDefinition[];
  requireOneOf: readonly string[] | null;
  mapping: ColumnMapping[];
  counts: Record<RowStatus | "UNCHECKED", number>;
  /** Earlier uploads of the same file. */
  sameFile: Array<{ id: string; createdAt: Date; status: string }>;
  can: { updateParticipants: boolean; seePersonalDetails: boolean };
  /** PROCESSING without progress for a while: confirming again resumes it. */
  stalled: boolean;
  /** Duplicate rows by kind, and the decisions taken on them. */
  duplicates: { EMAIL: number; POSSIBLE: number; ENROLLED: number; update: number; create: number };
  /** The first rows' cells, to help choose columns. Empty without `participants.update` on a participant import, or once expired. */
  samples: string[][];
};

/** Null when there is no such batch in the organisation. Throws ForbiddenError when the actor may not work with its type. */
export async function getImport(deps: ImportDeps, actor: ActorRef, id: string): Promise<ImportView | null> {
  const r = deps.store.repositories;
  const batch = isRecordId(id) ? await r.imports.find(actor.organisationId, id) : null;
  if (!batch) return null;
  const permissions = await authoriseType(r, actor, batch.type);
  const definition = definitionFor(batch.type);
  const programme = batch.programmeId ? await r.enrolments.findProgramme(actor.organisationId, batch.programmeId) : null;
  const duplicateRows = await r.imports.listRows(batch.id, ["DUPLICATE"], { skip: 0, take: batch.rowCount });
  const duplicates = { EMAIL: 0, POSSIBLE: 0, ENROLLED: 0, update: 0, create: 0 };
  for (const row of duplicateRows) {
    if (row.matches) duplicates[row.matches.kind] += 1;
    if (row.action === "UPDATE") duplicates.update += 1;
    if (row.action === "CREATE") duplicates.create += 1;
  }
  const showSamples = batch.type !== "PARTICIPANTS" || permissions.has("participants.update");
  const samples = showSamples ? (await r.imports.listRows(batch.id, null, { skip: 0, take: 3 })).flatMap((row) => (row.rawData ? [row.rawData] : [])) : [];
  return {
    batch,
    programme: programme && { id: programme.id, code: programme.code, title: programme.title, status: programme.status },
    fields: definition.fields,
    requireOneOf: definition.requireOneOf ?? null,
    mapping: await r.imports.mapping(batch.id),
    counts: await r.imports.rowCounts(batch.id),
    sameFile: await r.imports.findSameFile(actor.organisationId, batch.fileSha256, batch.id),
    can: { updateParticipants: permissions.has("participants.update"), seePersonalDetails: permissions.has("participants.update") },
    stalled: batch.status === "PROCESSING" && deps.now().getTime() - batch.updatedAt.getTime() > STALE_RUN_MS,
    duplicates,
    samples,
  };
}

/** A row as review shows it: the mapped values by field (personal details hidden without `participants.update`). */
export type ImportRowView = Omit<ImportRow, "rawData" | "normalisedData"> & {
  values: Record<string, string> | null;
  hidden: string[];
};

export async function listImportRows(
  deps: ImportDeps,
  actor: ActorRef,
  id: string,
  filter: { statuses: readonly RowStatus[] | null; page?: number },
): Promise<{ rows: ImportRowView[]; total: number; page: number; pageCount: number } | null> {
  const r = deps.store.repositories;
  const batch = isRecordId(id) ? await r.imports.find(actor.organisationId, id) : null;
  if (!batch) return null;
  const permissions = await authoriseType(r, actor, batch.type);
  const personal = batch.type === "PARTICIPANTS" && !permissions.has("participants.update");
  const mapping = await r.imports.mapping(batch.id);

  const total = await r.imports.countRows(batch.id, filter.statuses);
  const pageCount = Math.max(1, Math.ceil(total / IMPORT_ROWS_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(filter.page ?? 1)), pageCount);
  const rows = await r.imports.listRows(batch.id, filter.statuses, { skip: (page - 1) * IMPORT_ROWS_PAGE_SIZE, take: IMPORT_ROWS_PAGE_SIZE });

  return {
    total,
    page,
    pageCount,
    // The normalised values may hold personal details; the view shows the cells instead, filtered.
    rows: rows.map(({ rawData, normalisedData, ...row }) => {
      void normalisedData;
      const hidden: string[] = [];
      let values: Record<string, string> | null = null;
      if (rawData) {
        values = {};
        for (const m of mapping) {
          if (!m.targetField) continue;
          const value = (rawData[m.columnIndex] ?? "").trim();
          if (personal && isPersonalField(m.targetField)) {
            if (value) hidden.push(m.targetField);
          } else if (value) {
            values[m.targetField] = value;
          }
        }
      }
      return { ...row, values, hidden };
    }),
  };
}

const REPORT_STATUSES: readonly RowStatus[] = ["INVALID", "UNMATCHED", "DUPLICATE", "SKIPPED", "FAILED"];
const describe = (errors: RowError[], labels: Map<string, string>) =>
  errors.map((e) => (e.field ? `${labels.get(e.field) ?? e.field}: ${e.message}` : e.message)).join("; ");

/**
 * A CSV of every row that wasn't (or won't be) imported, with the reasons and
 * the row's original cells. Cells that a spreadsheet would run as formulas are
 * neutralised. Columns mapped to personal details are left out without
 * `participants.update`. Null when there is no such batch.
 */
export async function importProblemReport(deps: ImportDeps, actor: ActorRef, id: string): Promise<{ fileName: string; csv: string } | null> {
  const r = deps.store.repositories;
  const batch = isRecordId(id) ? await r.imports.find(actor.organisationId, id) : null;
  if (!batch) return null;
  const permissions = await authoriseType(r, actor, batch.type);
  const definition = definitionFor(batch.type);
  const labels = new Map(definition.fields.map((f) => [f.key, f.label]));
  const mapping = await r.imports.mapping(batch.id);
  const hide = batch.type === "PARTICIPANTS" && !permissions.has("participants.update");
  const columns = mapping.filter((m) => !(hide && m.targetField && isPersonalField(m.targetField)));

  const rows = await r.imports.listRows(batch.id, REPORT_STATUSES, { skip: 0, take: batch.rowCount });
  const lines = [csvLine(["Row", "Status", "Problem", ...columns.map((c) => c.header)])];
  for (const row of rows) {
    lines.push(csvLine([row.rowNumber, row.status, describe(row.errors, labels), ...columns.map((c) => row.rawData?.[c.columnIndex] ?? "")]));
  }
  const base = batch.fileName.replace(/\.[A-Za-z0-9]+$/, "").replace(/[^A-Za-z0-9 ._-]/g, "_").slice(0, 80) || "import";
  // The BOM makes spreadsheet apps read the file as UTF-8.
  return { fileName: `${base}-problems.csv`, csv: `﻿${lines.join("\r\n")}\r\n` };
}

/** A blank CSV with the type's columns, for staff to fill in. */
export function importTemplate(type: ImportType): { fileName: string; csv: string } {
  const definition = definitionFor(type);
  const fileName = type === "PARTICIPANTS" ? "participants-template.csv" : "enrolments-template.csv";
  return { fileName, csv: `﻿${csvLine(definition.fields.map((f) => f.label))}\r\n` };
}
