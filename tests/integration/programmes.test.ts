import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { ForbiddenError } from "@/lib/errors";
import type { RoleKey } from "@/lib/permissions";
import { listRecentActivity } from "@/modules/audit";
import { PROGRAMME_FIELDS } from "@/modules/programmes";
import {
  changeProgrammeStatus,
  createProgramme,
  deleteProgramme,
  getProgramme,
  getProgrammeHistory,
  getProgrammeOverview,
  listProgrammes,
  programmeDeps,
  updateProgramme,
  type ProgrammeDeps,
} from "@/modules/programmes/server";
import { assignRole, createOrganisation, createUser, removeFixtures } from "./support/fixtures";

afterAll(removeFixtures);

const ctx = { ip: null };

async function staff(role: RoleKey, organisationId?: string) {
  const orgId = organisationId ?? (await createOrganisation()).id;
  const user = await createUser();
  await assignRole(user.id, role, orgId);
  return { userId: user.id, organisationId: orgId };
}
type Actor = Awaited<ReturnType<typeof staff>>;

const uniqueCode = () => `T-${randomUUID().slice(0, 8).toUpperCase()}`;
const GRADED = { minimumScore: "0", maximumScore: "100", passingScore: "50" };

const values = (over: object = {}) => ({ code: uniqueCode(), title: "First Aid", deliveryMode: "IN_PERSON", gradingMode: "NUMERICAL", ...over });

async function created(actor: Actor, over: object = {}, deps: ProgrammeDeps = programmeDeps) {
  const result = await createProgramme(deps, actor, values(over), ctx);
  if (result.status !== "created") throw new Error(`Not created: ${JSON.stringify(result)}`);
  return result.id;
}

const find = async (actor: Actor, id: string) => (await getProgramme(programmeDeps, actor, id))!.programme;

/** Edits the programme as it stands, changing only `over`. */
async function edit(actor: Actor, id: string, over: object, expectedUpdatedAt?: string) {
  const current = await find(actor, id);
  const form = Object.fromEntries(PROGRAMME_FIELDS.map((f) => [f, current[f]]));
  return updateProgramme(programmeDeps, actor, { id, expectedUpdatedAt: expectedUpdatedAt ?? current.updatedAt.toISOString(), values: { ...form, ...over } }, ctx);
}

const step = (actor: Actor, id: string, action: string, deps: ProgrammeDeps = programmeDeps) => changeProgrammeStatus(deps, actor, { id, action }, ctx);

async function advance(actor: Actor, id: string, actions: string[]) {
  for (const action of actions) expect((await step(actor, id, action)).status).toBe("changed");
}

const audit = (entityId: string) => db.auditLog.findMany({ where: { entityId }, orderBy: [{ at: "asc" }, { id: "asc" }] });
const at = (iso: string): ProgrammeDeps => ({ ...programmeDeps, now: () => new Date(iso) });

describe("creating programmes", () => {
  it("makes a draft with its grading and an audit entry", async () => {
    const actor = await staff("PROGRAMME_MANAGER");
    const id = await created(actor, { code: " fa-2027-01 ", ...GRADED, decimalPlaces: "1", passingScore: "49.5", capacity: "30" });
    const p = await find(actor, id);
    expect(p).toMatchObject({ code: "FA-2027-01", status: "DRAFT", minimumScore: 0, maximumScore: 100, passingScore: 49.5, decimalPlaces: 1, capacity: 30 });
    expect(await db.programmeGrading.count({ where: { programmeId: id } })).toBe(1);
    expect((await audit(id)).map((e) => [e.action, e.actorId, e.metadata])).toEqual([["programme.created", actor.userId, { code: "FA-2027-01" }]]);
  });

  it.each(["REGISTRAR", "RESULTS_OFFICER", "CERTIFICATION_OFFICER", "PARTICIPANT"] as const)("is refused to %s", async (role) => {
    const actor = await staff(role);
    await expect(createProgramme(programmeDeps, actor, values(), ctx)).rejects.toThrow(ForbiddenError);
  });

  it("keeps codes unique per organisation, ignoring case", async () => {
    const a = await staff("PROGRAMME_MANAGER");
    const b = await staff("PROGRAMME_MANAGER");
    const code = uniqueCode();
    const first = await created(a, { code });
    expect(await createProgramme(programmeDeps, a, values({ code: code.toLowerCase() }), ctx)).toEqual({ status: "code_in_use", by: first });
    await created(b, { code });
  });

  it("gives a code to only one of several people taking it at once", async () => {
    const org = await createOrganisation();
    const actors = await Promise.all([0, 1, 2, 3, 4].map(() => staff("PROGRAMME_MANAGER", org.id)));
    const code = uniqueCode();
    const results = await Promise.all(actors.map((a) => createProgramme(programmeDeps, a, values({ code }), ctx)));
    expect(results.filter((r) => r.status === "created")).toHaveLength(1);
    expect(results.filter((r) => r.status === "code_in_use")).toHaveLength(4);
  });

  it("returns field errors and saves nothing for invalid details", async () => {
    const actor = await staff("ADMIN");
    const result = await createProgramme(programmeDeps, actor, values({ code: "x", startDate: "2027-03-02", endDate: "2027-03-01" }), ctx);
    expect(result).toMatchObject({ status: "invalid", fieldErrors: { code: [expect.any(String)] } });
    expect(await db.programme.count({ where: { organisationId: actor.organisationId } })).toBe(0);
  });
});

describe("editing programmes", () => {
  it("records old and new values of the fields that changed", async () => {
    const actor = await staff("PROGRAMME_MANAGER");
    const id = await created(actor, { capacity: "20" });
    expect(await edit(actor, id, { title: "First Aid at Work", capacity: "", selfEnrolmentEnabled: "on" })).toEqual({
      status: "updated",
      fields: ["title", "capacity", "selfEnrolmentEnabled"],
    });
    const entry = (await audit(id)).at(-1)!;
    expect(entry).toMatchObject({
      action: "programme.updated",
      before: { title: "First Aid", capacity: 20, selfEnrolmentEnabled: false },
      after: { title: "First Aid at Work", capacity: null, selfEnrolmentEnabled: true },
    });
    expect(await edit(actor, id, {})).toEqual({ status: "unchanged" });
  });

  it("refuses a form opened before someone else saved", async () => {
    const actor = await staff("PROGRAMME_MANAGER");
    const id = await created(actor);
    const stale = (await find(actor, id)).updatedAt.toISOString();
    await edit(actor, id, { title: "Changed first" });
    expect(await edit(actor, id, { title: "Changed second" }, stale)).toEqual({ status: "conflict" });
    expect((await find(actor, id)).title).toBe("Changed first");
  });

  it("fixes the code and requires complete grading once published", async () => {
    const actor = await staff("PROGRAMME_MANAGER");
    const id = await created(actor, GRADED);
    expect((await edit(actor, id, { code: uniqueCode() })).status).toBe("updated"); // still a draft
    await advance(actor, id, ["publish"]);
    expect(await edit(actor, id, { code: uniqueCode() })).toMatchObject({ status: "invalid", fieldErrors: { code: [expect.any(String)] } });
    expect(await edit(actor, id, { passingScore: "" })).toMatchObject({ status: "invalid", fieldErrors: { passingScore: [expect.any(String)] } });
    expect(await edit(actor, id, { passingScore: "60", title: "Renamed" })).toMatchObject({ status: "updated" });
    expect(await edit(actor, id, { gradingMode: "PASS_FAIL" })).toMatchObject({ status: "updated" });
    expect(await find(actor, id)).toMatchObject({ gradingMode: "PASS_FAIL", minimumScore: null, passingScore: null });
  });

  it("refuses completed and archived programmes", async () => {
    const actor = await staff("PROGRAMME_MANAGER");
    const id = await created(actor, GRADED);
    await advance(actor, id, ["publish", "start", "complete"]);
    expect(await edit(actor, id, { title: "Too late" })).toEqual({ status: "not_editable", current: "COMPLETED" });
  });
});

describe("programme lifecycle", () => {
  it("publishes only complete grading, then moves one step at a time", async () => {
    const actor = await staff("PROGRAMME_MANAGER");
    const id = await created(actor, { minimumScore: "0" });
    expect(await step(actor, id, "publish")).toEqual({ status: "incomplete_grading", fields: ["maximumScore", "passingScore"] });
    expect(await step(actor, id, "start")).toEqual({ status: "not_allowed", current: "DRAFT" });
    await edit(actor, id, { maximumScore: "100", passingScore: "50" });
    await advance(actor, id, ["publish"]);
    expect(await step(actor, id, "publish")).toEqual({ status: "unchanged" });
    expect(await step(actor, id, "complete")).toEqual({ status: "not_allowed", current: "PUBLISHED" });
    await advance(actor, id, ["start"]);
    expect(await step(actor, id, "complete", at("2027-06-30T23:30:00Z"))).toMatchObject({ status: "changed", to: "COMPLETED" });
    expect((await find(actor, id)).completionDate).toBe("2027-06-30");
    await advance(actor, id, ["archive"]);
    expect(await step(actor, id, "archive")).toEqual({ status: "unchanged" });
    expect((await audit(id)).filter((e) => e.action === "programme.status_changed").map((e) => e.metadata)).toEqual([
      { from: "DRAFT", to: "PUBLISHED" },
      { from: "PUBLISHED", to: "IN_PROGRESS", enrolmentsStarted: 0 },
      { from: "IN_PROGRESS", to: "COMPLETED" },
      { from: "COMPLETED", to: "ARCHIVED" },
    ]);
  });

  it("publishes pass/fail programmes without scores", async () => {
    const actor = await staff("ADMIN");
    const id = await created(actor, { gradingMode: "PASS_FAIL" });
    await advance(actor, id, ["publish"]);
  });

  it("treats unknown actions and ids as not found", async () => {
    const actor = await staff("ADMIN");
    const id = await created(actor, GRADED);
    expect(await step(actor, id, "unpublish")).toEqual({ status: "not_found" });
    expect(await step(actor, id, "constructor")).toEqual({ status: "not_found" });
    expect(await step(actor, "no-such-id", "publish")).toEqual({ status: "not_found" });
    expect(await step(actor, "'; DROP TABLE programme; --", "publish")).toEqual({ status: "not_found" });
  });

  it("needs programmes.update to change status and leaves read-only roles out", async () => {
    const manager = await staff("PROGRAMME_MANAGER");
    const id = await created(manager, GRADED);
    const registrar = await staff("REGISTRAR", manager.organisationId);
    await expect(step(registrar, id, "publish")).rejects.toThrow(ForbiddenError);
    await expect(deleteProgramme(programmeDeps, registrar, { id }, ctx)).rejects.toThrow(ForbiddenError);
    await expect(edit(registrar, id, { title: "Nope" })).rejects.toThrow(ForbiddenError);
    expect((await getProgramme(programmeDeps, registrar, id))?.can).toEqual({ update: false, publish: false });
  });
});

describe("deleting programmes", () => {
  it("removes a draft or published programme with its grading, keeping the audit trail", async () => {
    const actor = await staff("PROGRAMME_MANAGER");
    const draft = await created(actor);
    const published = await created(actor, GRADED);
    await advance(actor, published, ["publish"]);
    for (const id of [draft, published]) {
      const { code } = await find(actor, id);
      expect(await deleteProgramme(programmeDeps, actor, { id }, ctx)).toEqual({ status: "deleted", code });
      expect(await db.programmeGrading.count({ where: { programmeId: id } })).toBe(0);
      expect((await audit(id)).at(-1)).toMatchObject({ action: "programme.deleted", metadata: { code } });
    }
  });

  it("refuses programmes that have started", async () => {
    const actor = await staff("PROGRAMME_MANAGER");
    const id = await created(actor, GRADED);
    await advance(actor, id, ["publish", "start"]);
    expect(await deleteProgramme(programmeDeps, actor, { id }, ctx)).toEqual({ status: "not_allowed", current: "IN_PROGRESS" });
  });
});

describe("organisation boundaries", () => {
  it("hide another organisation's programme everywhere", async () => {
    const owner = await staff("ADMIN");
    const outsider = await staff("ADMIN");
    const id = await created(owner, GRADED);
    expect(await getProgramme(programmeDeps, outsider, id)).toBeNull();
    const expectedUpdatedAt = (await find(owner, id)).updatedAt.toISOString();
    expect(await updateProgramme(programmeDeps, outsider, { id, expectedUpdatedAt, values: values() }, ctx)).toEqual({ status: "not_found" });
    expect(await step(outsider, id, "publish")).toEqual({ status: "not_found" });
    expect(await deleteProgramme(programmeDeps, outsider, { id }, ctx)).toEqual({ status: "not_found" });
    expect(await getProgrammeHistory(programmeDeps, outsider, id)).toEqual([]);
    expect((await listProgrammes(programmeDeps, outsider, {})).total).toBe(0);
    expect((await find(owner, id)).status).toBe("DRAFT");
  });
});

describe("programme list, history and overview", () => {
  it("searches code and title, literally, and hides archived by default", async () => {
    const actor = await staff("PROGRAMME_MANAGER");
    await created(actor, { code: "SAFE-01", title: "Fire Safety" });
    await created(actor, { code: "AID-01", title: "100% First Aid" });
    const archived = await created(actor, { code: "OLD-01", title: "Old Safety", ...GRADED });
    await advance(actor, archived, ["publish", "start", "complete", "archive"]);
    const codes = async (filter: object) => (await listProgrammes(programmeDeps, actor, filter)).items.map((p) => p.code).sort();
    expect(await codes({})).toEqual(["AID-01", "SAFE-01"]);
    expect(await codes({ query: "safe" })).toEqual(["SAFE-01"]);
    expect(await codes({ query: "safe", statuses: ["ARCHIVED"] })).toEqual(["OLD-01"]);
    expect(await codes({ query: "100%" })).toEqual(["AID-01"]);
    expect(await codes({ query: "%" })).toEqual(["AID-01"]);
    expect(await codes({ query: "_" })).toEqual([]);
  });

  it("shows history to audit readers only", async () => {
    const admin = await staff("ADMIN");
    const id = await created(admin, { capacity: "10" });
    await edit(admin, id, { capacity: "12" });
    const history = await getProgrammeHistory(programmeDeps, admin, id);
    expect(history.map((e) => e.action)).toEqual(["programme.updated", "programme.created"]);
    expect(history[0].changes).toEqual([{ field: "capacity", before: 10, after: 12 }]);
    const manager = await staff("PROGRAMME_MANAGER", admin.organisationId);
    await expect(getProgrammeHistory(programmeDeps, manager, id)).rejects.toThrow(ForbiddenError);
  });

  it("counts programmes by status and those due to start", async () => {
    const actor = await staff("PROGRAMME_MANAGER");
    const deps = at("2027-03-15T12:00:00Z");
    await created(actor);
    for (const startDate of ["2027-03-15", "2027-03-16", ""]) {
      const id = await created(actor, { ...GRADED, startDate });
      await advance(actor, id, ["publish"]);
    }
    const running = await created(actor, GRADED);
    await advance(actor, running, ["publish", "start"]);
    expect(await getProgrammeOverview(deps, actor)).toEqual({ current: 5, draft: 1, published: 3, inProgress: 1, completed: 0, dueToStart: 1 });
  });

  it("names programmes in the activity feed by code", async () => {
    const actor = await staff("ADMIN");
    const id = await created(actor, { code: "FEED-01" });
    const [latest] = await listRecentActivity(actor.organisationId, 1);
    expect(latest.subject).toEqual({ kind: "programme", id, code: "FEED-01" });
  });
});

describe("database constraints", () => {
  it("refuse inconsistent rows written around the application", async () => {
    const actor = await staff("ADMIN");
    const id = await created(actor, GRADED);
    const sql = (statement: string) => db.$executeRawUnsafe(statement, id);
    await expect(sql(`UPDATE programme SET code = 'lower' WHERE id = $1`)).rejects.toThrow(/programme_code_format/);
    await expect(sql(`UPDATE programme SET start_date = '2027-03-02', end_date = '2027-03-01' WHERE id = $1`)).rejects.toThrow(/programme_dates_ordered/);
    await expect(sql(`UPDATE programme SET status = 'COMPLETED' WHERE id = $1`)).rejects.toThrow(/programme_completion_date_status/);
    await expect(sql(`UPDATE programme SET capacity = 0 WHERE id = $1`)).rejects.toThrow(/programme_capacity_positive/);
    await expect(sql(`UPDATE programme_grading SET passing_score = 101 WHERE programme_id = $1`)).rejects.toThrow(/programme_grading_scores_ordered/);
    await expect(sql(`UPDATE programme_grading SET mode = 'PASS_FAIL' WHERE programme_id = $1`)).rejects.toThrow(/programme_grading_scores_mode/);
    await expect(sql(`UPDATE programme_grading SET decimal_places = 3 WHERE programme_id = $1`)).rejects.toThrow(/programme_grading_decimal_places/);
  });

  it("keep organisations with programmes from being deleted", async () => {
    const actor = await staff("ADMIN");
    await created(actor);
    // Audit rows would block it too: remove them, so only the programme stands in the way.
    await db.auditLog.deleteMany({ where: { organisationId: actor.organisationId } });
    await expect(db.organisation.delete({ where: { id: actor.organisationId } })).rejects.toThrow(/programme_organisation_id_fkey|Foreign key/i);
  });
});
