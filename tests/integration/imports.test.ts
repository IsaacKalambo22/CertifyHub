import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { ForbiddenError } from "@/lib/errors";
import type { RoleKey } from "@/lib/permissions";
import { createParticipant, participantDeps, setParticipantStatus } from "@/modules/participants/server";
import { changeProgrammeStatus, createProgramme, programmeDeps } from "@/modules/programmes/server";
import { enrolmentDeps, enrolParticipants } from "@/modules/enrolments/server";
import {
  cancelImport,
  getImport,
  importDeps,
  importProblemReport,
  listImportRows,
  listImports,
  markImportReady,
  purgeExpiredImportData,
  reopenImportReview,
  runImport,
  saveMapping,
  setRowActions,
  uploadImport,
  type ImportDeps,
} from "@/modules/imports/server";
import { assignRole, createOrganisation, createUser, removeFixtures } from "./support/fixtures";
import { xlsx } from "../support/xlsx";

afterAll(removeFixtures);

const ctx = { ip: null };

async function staff(role: RoleKey, organisationId?: string) {
  const orgId = organisationId ?? (await createOrganisation()).id;
  const user = await createUser();
  await assignRole(user.id, role, orgId);
  return { userId: user.id, organisationId: orgId };
}
type Actor = Awaited<ReturnType<typeof staff>>;

const tag = () => randomUUID().replace(/[^a-f]/g, "").padEnd(8, "x").slice(0, 8);
const key = () => randomBytes(18).toString("base64url");
const csv = (text: string, name = "people.csv") => {
  const bytes = new TextEncoder().encode(text);
  return { name, type: "text/csv", size: bytes.length, bytes };
};

async function upload(actor: Actor, text: string, type = "PARTICIPANTS", programmeId?: string) {
  const r = await uploadImport(importDeps, actor, { type, programmeId, file: csv(text) }, ctx);
  if (r.status !== "uploaded") throw new Error(JSON.stringify(r));
  return r.id;
}

/** Upload, keep the suggested columns, and check the rows. */
async function staged(actor: Actor, text: string, type = "PARTICIPANTS", programmeId?: string) {
  const id = await upload(actor, text, type, programmeId);
  const mapping = (await db.importColumnMapping.findMany({ where: { batchId: id }, orderBy: { columnIndex: "asc" } })).map((m) => m.targetField);
  const r = await saveMapping(importDeps, actor, { id, mapping });
  if (r.status !== "checked") throw new Error(JSON.stringify(r));
  return id;
}

const rows = (batchId: string) => db.importRow.findMany({ where: { batchId }, orderBy: { rowNumber: "asc" } });
const statuses = async (batchId: string) => (await rows(batchId)).map((r) => [r.rowNumber, r.status]);

async function ready(actor: Actor, id: string, duplicateReason?: string) {
  const r = await markImportReady(importDeps, actor, { id, duplicateReason });
  if (r.status !== "ready") throw new Error(JSON.stringify(r));
}

async function participant(actor: Actor, values: object = {}) {
  const r = await createParticipant(participantDeps, actor, { firstName: `Ann${tag()}`, lastName: `Lee${tag()}`, ...values }, ctx);
  if (r.status !== "created") throw new Error(JSON.stringify(r));
  return db.participant.findUniqueOrThrow({ where: { id: r.id } });
}

async function programme(actor: Actor, over: object = {}) {
  const r = await createProgramme(programmeDeps, actor, { code: `I-${tag().toUpperCase()}`, title: "Course", deliveryMode: "ONLINE", gradingMode: "PASS_FAIL", ...over }, ctx);
  if (r.status !== "created") throw new Error(JSON.stringify(r));
  const published = await changeProgrammeStatus(programmeDeps, actor, { id: r.id, action: "publish" }, ctx);
  if (published.status !== "changed") throw new Error(JSON.stringify(published));
  return r.id;
}

describe("participant imports", () => {
  it("stages rows without touching participants, then creates them with numbers, history and audit, and no accounts", async () => {
    const actor = await staff("REGISTRAR");
    const id = await upload(
      actor,
      ["First name,Surname,E-mail,DOB,Sex,Country,Notes", "Ana,Phiri,ANA@example.org,1990-05-01,F,Malawi,x", "Ben,,ben@example.org,,,,", "Chi,Banda,,,m,ZM,"].join("\n"),
    );

    const view = await getImport(importDeps, actor, id);
    expect(view?.batch).toMatchObject({ status: "UPLOADED", type: "PARTICIPANTS", rowCount: 3, fileName: "people.csv", format: "CSV" });
    expect(view?.mapping.map((m) => m.targetField)).toEqual(["firstName", "lastName", "email", "dateOfBirth", "gender", "nationality", null]);
    expect(await statuses(id)).toEqual([[2, null], [3, null], [4, null]]);
    expect(await db.participant.count({ where: { organisationId: actor.organisationId } })).toBe(0);

    expect(await saveMapping(importDeps, actor, { id, mapping: view!.mapping.map((m) => m.targetField) })).toEqual({ status: "checked" });
    expect(await statuses(id)).toEqual([[2, "VALID"], [3, "INVALID"], [4, "VALID"]]);
    expect((await rows(id))[1].errors).toEqual([{ field: "lastName", message: "Enter a last name" }]);
    expect(await db.participant.count({ where: { organisationId: actor.organisationId } })).toBe(0);

    await ready(actor, id);
    const run = await runImport(importDeps, actor, { id, idempotencyKey: key() }, ctx);
    expect(run).toEqual({ status: "finished", outcome: "COMPLETED_WITH_ERRORS", summary: { committed: 2, skipped: 0, failed: 0, rejected: 1 } });

    const created = await db.participant.findMany({ where: { organisationId: actor.organisationId }, orderBy: { participantNumber: "asc" } });
    expect(created.map((p) => [p.participantNumber, p.firstName, p.email, p.gender, p.nationality, p.createdById])).toEqual([
      ["P-000001", "Ana", "ana@example.org", "FEMALE", "MW", actor.userId],
      ["P-000002", "Chi", null, "MALE", "ZM", actor.userId],
    ]);
    expect((await rows(id)).map((r) => r.targetEntityId)).toEqual([created[0].id, null, created[1].id]);
    expect(await db.user.count({ where: { email: "ana@example.org" } })).toBe(0);

    const audit = await db.auditLog.findMany({ where: { organisationId: actor.organisationId }, orderBy: [{ at: "asc" }, { id: "asc" }] });
    expect(audit.map((a) => a.action)).toEqual(["import.created", "import.confirmed", "participant.created", "participant.created", "import.completed"]);
    expect(audit[0]).toMatchObject({ entityType: "ImportBatch", metadata: { type: "PARTICIPANTS", format: "CSV", rowCount: 3 }, after: { fileName: "people.csv" } });
    expect(audit[2].metadata).toEqual({ participantNumber: "P-000001", importBatchId: id });
    expect(audit[4].metadata).toEqual({ status: "COMPLETED_WITH_ERRORS", committed: 2, skipped: 0, failed: 0, rejected: 1 });
  });

  it("flags an email already in use as a duplicate to skip or update, and updates only the fields the file gives", async () => {
    const actor = await staff("REGISTRAR");
    const existing = await participant(actor, { email: "dup@example.org", phone: "0999123456", address: "Old road" });
    const twin = await participant(actor, { email: "twin@example.org" });
    const id = await staged(actor, ["First name,Last name,Email,Address", `New,Name,DUP@example.org,New road`, `${twin.firstName},${twin.lastName},twin@example.org,`, "X,Y,dup@example.org,"].join("\n"));

    const all = await rows(id);
    expect(all.map((r) => [r.status, r.action])).toEqual([["DUPLICATE", "SKIP"], ["DUPLICATE", "SKIP"], ["INVALID", null]]);
    expect(all[0].matches).toEqual({ kind: "EMAIL", participants: [{ id: existing.id, participantNumber: existing.participantNumber, rules: ["EMAIL"] }] });
    expect(all[2].errors).toEqual([{ field: "email", message: "Same email as row 2" }]);

    expect(await setRowActions(importDeps, actor, { id, actions: [{ rowId: all[0].id, action: "CREATE" }] })).toEqual({ status: "invalid" });
    expect(await setRowActions(importDeps, actor, { id, actions: [{ rowId: all[0].id, action: "UPDATE" }, { rowId: all[1].id, action: "UPDATE" }] })).toEqual({ status: "saved", changed: 2 });
    await ready(actor, id);
    const run = await runImport(importDeps, actor, { id, idempotencyKey: key() }, ctx);
    expect(run).toMatchObject({ status: "finished", summary: { committed: 1, skipped: 1, failed: 0, rejected: 1 } });

    const after = await db.participant.findUniqueOrThrow({ where: { id: existing.id } });
    // Given: names and address. Not given: the phone stays.
    expect(after).toMatchObject({ firstName: "New", lastName: "Name", address: "New road", phone: "0999123456", email: "dup@example.org", participantNumber: existing.participantNumber });
    expect((await rows(id)).map((r) => [r.status, r.targetEntityId, r.errors])).toEqual([
      ["COMMITTED", existing.id, []],
      ["SKIPPED", twin.id, [{ field: null, message: `${twin.participantNumber} already has these details` }]],
      ["INVALID", null, [{ field: "email", message: "Same email as row 2" }]],
    ]);
    const update = await db.auditLog.findFirstOrThrow({ where: { entityId: existing.id, action: "participant.updated" } });
    expect(update).toMatchObject({
      metadata: { fields: ["firstName", "lastName", "address"], importBatchId: id },
      before: { firstName: existing.firstName, lastName: existing.lastName, address: "Old road" },
      after: { firstName: "New", lastName: "Name", address: "New road" },
    });
  });

  it("creates a row that resembles existing participants only on request, with a reason recorded", async () => {
    const actor = await staff("REGISTRAR");
    const existing = await participant(actor, { dateOfBirth: "1991-02-03" });
    const id = await staged(actor, ["First name,Last name,Date of birth", `${existing.firstName},${existing.lastName},1991-02-03`].join("\n"));
    const [row] = await rows(id);
    expect(row).toMatchObject({ status: "DUPLICATE", action: "SKIP", matches: { kind: "POSSIBLE", participants: [{ id: existing.id, rules: ["NAME_AND_DATE_OF_BIRTH"] }] } });

    await setRowActions(importDeps, actor, { id, actions: [{ rowId: row.id, action: "CREATE" }] });
    expect(await markImportReady(importDeps, actor, { id })).toMatchObject({ status: "reason_required" });
    await ready(actor, id, "Twins with the same name");
    expect(await runImport(importDeps, actor, { id, idempotencyKey: key() }, ctx)).toMatchObject({ summary: { committed: 1 } });

    const target = (await rows(id))[0].targetEntityId!;
    const override = await db.auditLog.findFirstOrThrow({ where: { entityId: target, action: "participant.duplicate_overridden" } });
    expect(override).toMatchObject({ metadata: { matches: [{ participantId: existing.id, rules: ["NAME_AND_DATE_OF_BIRTH"] }] }, after: { reason: "Twins with the same name" } });
  });

  it("checks rows again when committing: an email taken since review fails that row only", async () => {
    const actor = await staff("REGISTRAR");
    const id = await staged(actor, "First name,Last name,Email\nAna,Phiri,late@example.org\nBen,Banda,ben2@example.org");
    await ready(actor, id);
    const taken = await participant(actor, { email: "late@example.org" });
    const run = await runImport(importDeps, actor, { id, idempotencyKey: key() }, ctx);
    expect(run).toMatchObject({ outcome: "COMPLETED_WITH_ERRORS", summary: { committed: 1, failed: 1 } });
    expect((await rows(id))[0]).toMatchObject({ status: "FAILED", errors: [{ field: "email", message: `This email now belongs to ${taken.participantNumber}` }] });
  });

  it("two people in one file who look alike: the second is reported, not merged or doubled", async () => {
    const actor = await staff("REGISTRAR");
    const id = await staged(actor, "First name,Last name,Date of birth\nAna,Phiri,1990-01-01\nAna,Phiri,1990-01-01");
    await ready(actor, id);
    const run = await runImport(importDeps, actor, { id, idempotencyKey: key() }, ctx);
    expect(run).toMatchObject({ summary: { committed: 1, failed: 1 } });
    expect((await rows(id))[1].errors).toEqual([{ field: null, message: expect.stringMatching(/^Resembles P-000001/) }]);
  });

  it("reads XLSX dates and keeps cell text that looks like a formula as plain text", async () => {
    const actor = await staff("REGISTRAR");
    const book = xlsx([["First name", "Last name", "Date of birth", "Address"], ["Ana", "Phiri", 32874, "=1+1"]]);
    const r = await uploadImport(importDeps, actor, { type: "PARTICIPANTS", file: { name: "book.xlsx", type: "", size: book.length, bytes: book } }, ctx);
    if (r.status !== "uploaded") throw new Error(JSON.stringify(r));
    await saveMapping(importDeps, actor, { id: r.id, mapping: ["firstName", "lastName", "dateOfBirth", "address"] });
    await ready(actor, r.id);
    await runImport(importDeps, actor, { id: r.id, idempotencyKey: key() }, ctx);
    const created = await db.participant.findFirstOrThrow({ where: { organisationId: actor.organisationId } });
    expect(created.dateOfBirth?.toISOString().slice(0, 10)).toBe("1990-01-01");
    expect(created.address).toBe("=1+1");

    const report = await importProblemReport(importDeps, actor, r.id);
    expect(report?.csv).toBe("﻿Row,Status,Problem,First name,Last name,Date of birth,Address\r\n");
  });
});

describe("running an import", () => {
  it("runs once per confirmation: the same key again is a replay, and a finished import can't run again", async () => {
    const actor = await staff("REGISTRAR");
    const id = await staged(actor, "First name,Last name\nAna,Phiri");
    await ready(actor, id);
    const k = key();
    const [a, b] = await Promise.all([runImport(importDeps, actor, { id, idempotencyKey: k }, ctx), runImport(importDeps, actor, { id, idempotencyKey: k }, ctx)]);
    expect([a.status, b.status].sort()).toEqual(expect.arrayContaining(["finished"]));
    expect(await runImport(importDeps, actor, { id, idempotencyKey: k }, ctx)).toMatchObject({ status: "already_run", outcome: "COMPLETED" });
    expect(await runImport(importDeps, actor, { id, idempotencyKey: key() }, ctx)).toEqual({ status: "not_allowed", current: "COMPLETED" });
    expect(await db.participant.count({ where: { organisationId: actor.organisationId } })).toBe(1);
    expect(await runImport(importDeps, actor, { id, idempotencyKey: "short" }, ctx)).toEqual({ status: "invalid_key" });
  });

  it("commits in chunks, and resumes an interrupted run with the rows not yet processed", async () => {
    const actor = await staff("REGISTRAR");
    const lines = Array.from({ length: 450 }, (_, i) => `P${i},Q${i}`);
    const id = await staged(actor, `First name,Last name\n${lines.join("\n")}`);
    await ready(actor, id);
    // As if a first run saved 200 rows and the server then stopped.
    await db.$executeRaw`UPDATE import_batch SET status = 'PROCESSING', idempotency_key = 'interrupted-run-key-1', confirmed_at = now(), updated_at = now() - interval '10 minutes' WHERE id = ${id}`;
    const first = await db.importRow.findMany({ where: { batchId: id }, orderBy: { rowNumber: "asc" }, take: 200 });
    await db.importRow.updateMany({ where: { id: { in: first.map((r) => r.id) } }, data: { status: "SKIPPED", processedAt: new Date() } });

    expect((await getImport(importDeps, actor, id))?.stalled).toBe(true);
    const run = await runImport(importDeps, actor, { id, idempotencyKey: key() }, ctx);
    expect(run).toMatchObject({ status: "finished", summary: { committed: 250, skipped: 200 } });
    expect(await db.participant.count({ where: { organisationId: actor.organisationId } })).toBe(250);
  }, 120_000);

  it("can go back to review, and be cancelled before it runs", async () => {
    const actor = await staff("REGISTRAR");
    const id = await staged(actor, "First name,Last name\nAna,Phiri");
    await ready(actor, id);
    expect(await reopenImportReview(importDeps, actor, { id })).toEqual({ status: "reopened" });
    expect(await cancelImport(importDeps, actor, { id }, ctx)).toEqual({ status: "cancelled" });
    expect(await saveMapping(importDeps, actor, { id, mapping: ["firstName", "lastName"] })).toEqual({ status: "not_allowed", current: "CANCELLED" });
    expect(await runImport(importDeps, actor, { id, idempotencyKey: key() }, ctx)).toEqual({ status: "not_allowed", current: "CANCELLED" });
  });

  it("refuses a mapping without the required columns, and a review with nothing to import", async () => {
    const actor = await staff("REGISTRAR");
    const id = await upload(actor, "First name,Last name\nAna,");
    expect(await saveMapping(importDeps, actor, { id, mapping: ["firstName", "firstName"] })).toEqual({
      status: "invalid",
      problems: [{ kind: "used_twice", field: "firstName" }, { kind: "missing", field: "lastName" }],
    });
    await saveMapping(importDeps, actor, { id, mapping: ["firstName", "lastName"] });
    expect(await markImportReady(importDeps, actor, { id })).toEqual({ status: "nothing_to_import" });
  });
});

describe("enrolment imports", () => {
  it("matches participants by number, then email; reports unmatched, inactive, mismatched and already enrolled; respects capacity", async () => {
    const actor = await staff("REGISTRAR");
    const manager = await staff("PROGRAMME_MANAGER", actor.organisationId);
    const programmeId = await programme(manager, { capacity: 3 });
    const [a, b, c, d, e] = [await participant(actor, { email: "a@example.org" }), await participant(actor, { email: "b@example.org" }), await participant(actor), await participant(actor), await participant(actor)];
    await setParticipantStatus(participantDeps, actor, { id: d.id, status: "INACTIVE" }, ctx);
    await enrolParticipants(enrolmentDeps, actor, { programmeId, participantIds: [e.id] }, ctx);

    const id = await staged(
      actor,
      [
        "Participant number,Email",
        `${a.participantNumber},`,
        ",B@example.org",
        "P-999999,",
        `${c.participantNumber},a@example.org`,
        `${d.participantNumber},`,
        `${e.participantNumber},`,
        ",a@example.org",
        `${c.participantNumber},`,
      ].join("\n"),
      "ENROLMENTS",
      programmeId,
    );
    expect(await statuses(id)).toEqual([[2, "VALID"], [3, "VALID"], [4, "UNMATCHED"], [5, "INVALID"], [6, "INVALID"], [7, "DUPLICATE"], [8, "INVALID"], [9, "VALID"]]);
    expect((await rows(id)).map((r) => (r.errors as Array<{ message: string }>)[0]?.message ?? null)).toEqual([
      null,
      null,
      "No participant has this number",
      `The email doesn't belong to ${c.participantNumber}`,
      `${d.participantNumber} isn't active`,
      null,
      "Same participant as row 2",
      null,
    ]);

    await ready(actor, id);
    const run = await runImport(importDeps, actor, { id, idempotencyKey: key() }, ctx);
    // Three places, one taken already: rows 2 and 3 get the last two, row 9 doesn't.
    expect(run).toMatchObject({ outcome: "COMPLETED_WITH_ERRORS", summary: { committed: 2, skipped: 1, failed: 1, rejected: 4 } });
    expect((await rows(id))[7]).toMatchObject({ status: "FAILED", errors: [{ message: "No place left in the programme" }] });
    const imported = await db.enrolment.findMany({ where: { importBatchId: id }, orderBy: { enrolmentNumber: "asc" } });
    expect(imported.map((x) => [x.participantId, x.source, x.status])).toEqual([[a.id, "IMPORT", "ENROLLED"], [b.id, "IMPORT", "ENROLLED"]]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: imported[0].id } });
    expect(audit.metadata).toMatchObject({ source: "IMPORT", importBatchId: id, programmeId });
  });

  it("needs a programme that takes enrolments", async () => {
    const actor = await staff("ADMIN");
    const draft = await createProgramme(programmeDeps, actor, { code: `D-${tag().toUpperCase()}`, title: "Draft", deliveryMode: "ONLINE", gradingMode: "PASS_FAIL" }, ctx);
    if (draft.status !== "created") throw new Error("draft");
    const file = csv("Email\na@example.org");
    expect(await uploadImport(importDeps, actor, { type: "ENROLMENTS", programmeId: draft.id, file }, ctx)).toEqual({ status: "programme_closed" });
    expect(await uploadImport(importDeps, actor, { type: "ENROLMENTS", programmeId: "nope", file }, ctx)).toEqual({ status: "programme_not_found" });
  });
});

describe("access", () => {
  it("lets each role run only the import types it has every permission for", async () => {
    const registrar = await staff("REGISTRAR");
    const manager = await staff("PROGRAMME_MANAGER", registrar.organisationId);
    const officer = await staff("RESULTS_OFFICER", registrar.organisationId);
    const file = csv("First name,Last name\nAna,Phiri");
    await expect(uploadImport(importDeps, manager, { type: "PARTICIPANTS", file }, ctx)).rejects.toThrow(ForbiddenError);
    await expect(uploadImport(importDeps, officer, { type: "ENROLMENTS", file }, ctx)).rejects.toThrow(ForbiddenError);

    const id = await upload(registrar, "First name,Last name\nAna,Phiri");
    await expect(getImport(importDeps, manager, id)).rejects.toThrow(ForbiddenError);
    await expect(saveMapping(importDeps, manager, { id, mapping: ["firstName", "lastName"] })).rejects.toThrow(ForbiddenError);
    await expect(importProblemReport(importDeps, manager, id)).rejects.toThrow(ForbiddenError);
    expect((await listImports(importDeps, manager, {})).items).toEqual([]);
    await expect(listImports(importDeps, officer, {})).rejects.toThrow(ForbiddenError);
    expect((await listImports(importDeps, registrar, {})).items.map((b) => b.id)).toEqual([id]);
  });

  it("never shows or changes another organisation's import", async () => {
    const a = await staff("ADMIN");
    const b = await staff("ADMIN");
    const id = await upload(a, "First name,Last name\nAna,Phiri");
    expect(await getImport(importDeps, b, id)).toBeNull();
    expect(await listImportRows(importDeps, b, id, { statuses: null })).toBeNull();
    expect(await saveMapping(importDeps, b, { id, mapping: ["firstName", "lastName"] })).toEqual({ status: "not_found" });
    expect(await cancelImport(importDeps, b, { id }, ctx)).toEqual({ status: "not_found" });
    expect(await runImport(importDeps, b, { id, idempotencyKey: key() }, ctx)).toEqual({ status: "not_found" });
  });
});

describe("retention and reports", () => {
  it("clears staged cell values after expiry but keeps statuses, problems and totals", async () => {
    const actor = await staff("REGISTRAR");
    const id = await staged(actor, "First name,Last name\nAna,\nBen,Banda");
    const later: ImportDeps = { ...importDeps, now: () => new Date(Date.now() + 181 * 24 * 60 * 60 * 1000) };
    expect(await purgeExpiredImportData(importDeps)).toBe(0);
    expect(await purgeExpiredImportData(later)).toBeGreaterThanOrEqual(1);
    expect((await rows(id)).map((r) => [r.status, r.rawData, r.normalisedData, r.errors])).toEqual([
      ["INVALID", null, null, [{ field: "lastName", message: "Enter a last name" }]],
      ["VALID", null, null, []],
    ]);
    expect(await saveMapping(importDeps, actor, { id, mapping: ["firstName", "lastName"] })).toEqual({ status: "expired" });
    expect((await getImport(importDeps, actor, id))?.batch.dataPurgedAt).not.toBeNull();
  });

  it("lists rejected rows with reasons and neutralises formulas in the report", async () => {
    const actor = await staff("REGISTRAR");
    const id = await staged(actor, 'First name,Last name,Email\n=HYPERLINK("x"),,bad\n"@SUM(1)",Banda,ok@example.org');
    const report = await importProblemReport(importDeps, actor, id);
    expect(report?.fileName).toBe("people-problems.csv");
    expect(report?.csv.split("\r\n")).toEqual([
      "﻿Row,Status,Problem,First name,Last name,Email",
      `2,INVALID,Last name: Enter a last name; Email: Enter a valid email address,"'=HYPERLINK(""x"")",,bad`,
      "",
    ]);
  });
});
