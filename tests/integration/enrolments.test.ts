import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { ForbiddenError } from "@/lib/errors";
import type { RoleKey } from "@/lib/permissions";
import {
  changeEnrolmentStatus,
  enrolmentDeps,
  enrolParticipants,
  getEnrolment,
  getEnrolmentOverview,
  getProgrammeEnrolmentSummary,
  listParticipantEnrolments,
  listProgrammeEnrolments,
  type EnrolmentDeps,
} from "@/modules/enrolments/server";
import { createParticipant, participantDeps, setParticipantStatus } from "@/modules/participants/server";
import { changeProgrammeStatus, createProgramme, deleteProgramme, programmeDeps } from "@/modules/programmes/server";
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

const letters = () => randomUUID().replace(/[^a-f]/g, "").padEnd(8, "x").slice(0, 8);

async function participant(actor: Actor) {
  const r = await createParticipant(participantDeps, actor, { firstName: `Ann${letters()}`, lastName: `Lee${letters()}` }, ctx);
  if (r.status !== "created") throw new Error(JSON.stringify(r));
  return r.id;
}

/** A programme taken through `steps` (default: published). */
async function programme(actor: Actor, over: object = {}, steps = ["publish"]) {
  const r = await createProgramme(
    programmeDeps,
    actor,
    { code: `T-${letters().toUpperCase()}`, title: "Course", deliveryMode: "ONLINE", gradingMode: "PASS_FAIL", ...over },
    ctx,
  );
  if (r.status !== "created") throw new Error(JSON.stringify(r));
  for (const action of steps) await moveProgramme(actor, r.id, action);
  return r.id;
}

async function moveProgramme(actor: Actor, id: string, action: string) {
  const r = await changeProgrammeStatus(programmeDeps, actor, { id, action }, ctx);
  if (r.status !== "changed") throw new Error(`${action}: ${JSON.stringify(r)}`);
  return r;
}

const enrol = (actor: Actor, programmeId: string, participantIds: string[], deps: EnrolmentDeps = enrolmentDeps) =>
  enrolParticipants(deps, actor, { programmeId, participantIds }, ctx);

async function enrolled(actor: Actor, programmeId: string, participantId: string) {
  const r = await enrol(actor, programmeId, [participantId]);
  if (r.status !== "done" || r.enrolled.length !== 1) throw new Error(JSON.stringify(r));
  return r.enrolled[0];
}

const change = (actor: Actor, id: string, action: string, reason?: string, deps: EnrolmentDeps = enrolmentDeps) =>
  changeEnrolmentStatus(deps, actor, { id, action, reason }, ctx);

const row = (id: string) => db.enrolment.findUniqueOrThrow({ where: { id }, include: { history: { orderBy: [{ changedAt: "asc" }, { id: "asc" }] } } });

describe("enrolling", () => {
  it("numbers enrolments per organisation and records history and audit", async () => {
    const a = await staff("REGISTRAR");
    const manager = await staff("PROGRAMME_MANAGER", a.organisationId);
    const b = await staff("ADMIN");
    const pa = await programme(manager);
    const pb = await programme(b);
    const first = await enrolled(a, pa, await participant(a));
    expect(first.enrolmentNumber).toBe("E-000001");
    expect((await enrolled(a, pa, await participant(a))).enrolmentNumber).toBe("E-000002");
    expect((await enrolled(b, pb, await participant(b))).enrolmentNumber).toBe("E-000001");

    const e = await row(first.enrolmentId);
    expect(e).toMatchObject({ status: "ENROLLED", source: "ADMIN", createdById: a.userId, completedAt: null });
    expect(e.history.map((h) => [h.previousStatus, h.newStatus, h.changedById])).toEqual([[null, "ENROLLED", a.userId]]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: first.enrolmentId } });
    expect(audit).toMatchObject({
      action: "enrolment.created",
      entityType: "Enrolment",
      metadata: { enrolmentNumber: "E-000001", participantId: e.participantId, programmeId: pa, source: "ADMIN", status: "ENROLLED" },
    });
  });

  it("starts new enrolments as in progress once the programme is under way", async () => {
    const actor = await staff("ADMIN");
    const id = await programme(actor, {}, ["publish", "start"]);
    const { enrolmentId } = await enrolled(actor, id, await participant(actor));
    expect((await row(enrolmentId)).status).toBe("IN_PROGRESS");
  });

  it("checks each participant and enrols the rest", async () => {
    const actor = await staff("ADMIN");
    const outsider = await staff("ADMIN");
    const id = await programme(actor, { capacity: "3" });
    const [ok1, already, inactive, archived, ok2, overflow] = await Promise.all(Array.from({ length: 6 }, () => participant(actor)));
    const foreign = await participant(outsider);
    await enrolled(actor, id, already);
    await setParticipantStatus(participantDeps, actor, { id: inactive, status: "INACTIVE" }, ctx);
    await setParticipantStatus(participantDeps, actor, { id: archived, status: "ARCHIVED" }, ctx);

    const result = await enrol(actor, id, [ok1, already, inactive, archived, foreign, "bad id!", ok2, overflow, ok1]);
    expect(result.status).toBe("done");
    if (result.status !== "done") return;
    expect(result.enrolled.map((e) => e.participantId)).toEqual([ok1, ok2]);
    expect(result.skipped.map((s) => [s.participantId, s.reason])).toEqual([
      [already, "already_enrolled"],
      [inactive, "participant_not_active"],
      [archived, "participant_not_active"],
      [foreign, "not_found"],
      ["bad id!", "not_found"],
      [overflow, "programme_full"],
    ]);
    expect(await getProgrammeEnrolmentSummary(enrolmentDeps, actor, id)).toMatchObject({ active: 3, capacity: 3, open: false });
  });

  it("never goes over capacity when several people enrol at once", async () => {
    const org = await createOrganisation();
    const actors = await Promise.all([0, 1, 2, 3, 4, 5].map(() => staff("REGISTRAR", org.id)));
    const manager = await staff("PROGRAMME_MANAGER", org.id);
    const id = await programme(manager, { capacity: "3" });
    const people = await Promise.all(actors.map((a) => participant(a)));
    const results = await Promise.all(actors.map((a, i) => enrol(a, id, [people[i]])));
    const count = (reason: string) => results.flatMap((r) => (r.status === "done" ? r.skipped : [])).filter((s) => s.reason === reason).length;
    expect(results.flatMap((r) => (r.status === "done" ? r.enrolled : []))).toHaveLength(3);
    expect(count("programme_full")).toBe(3);
    expect(await db.enrolment.count({ where: { programmeId: id } })).toBe(3);
  });

  it("enrols the same person only once even when two people try at once", async () => {
    const org = await createOrganisation();
    const [a, b] = await Promise.all([staff("REGISTRAR", org.id), staff("REGISTRAR", org.id)]);
    const id = await programme(await staff("ADMIN", org.id));
    const person = await participant(a);
    const results = await Promise.all([enrol(a, id, [person]), enrol(b, id, [person])]);
    expect(results.flatMap((r) => (r.status === "done" ? r.enrolled : []))).toHaveLength(1);
  });

  it("only takes published and in-progress programmes of the organisation", async () => {
    const actor = await staff("ADMIN");
    const person = await participant(actor);
    expect(await enrol(actor, await programme(actor, {}, []), [person])).toEqual({ status: "programme_closed", current: "DRAFT" });
    expect(await enrol(actor, await programme(actor, {}, ["publish", "start", "complete"]), [person])).toEqual({ status: "programme_closed", current: "COMPLETED" });
    const other = await staff("ADMIN");
    expect(await enrol(actor, await programme(other), [person])).toEqual({ status: "programme_not_found" });
    expect(await enrol(actor, await programme(actor), [])).toEqual({ status: "none_selected" });
    expect(await enrol(actor, await programme(actor), Array.from({ length: 101 }, (_, i) => `p${i}`))).toEqual({ status: "too_many", max: 100 });
  });

  it("is refused without enrolments.manage", async () => {
    const admin = await staff("ADMIN");
    const id = await programme(admin);
    const person = await participant(admin);
    for (const role of ["RESULTS_OFFICER", "CERTIFICATION_OFFICER", "PARTICIPANT"] as const) {
      await expect(enrol(await staff(role, admin.organisationId), id, [person])).rejects.toThrow(ForbiddenError);
    }
  });
});

describe("enrolment status", () => {
  it("moves forward with the programme, and completing records the time", async () => {
    const actor = await staff("PROGRAMME_MANAGER");
    const id = await programme(actor);
    const { enrolmentId } = await enrolled(actor, id, await participant(await staff("REGISTRAR", actor.organisationId)));
    expect(await change(actor, enrolmentId, "start")).toEqual({ status: "programme_not_ready", programmeStatus: "PUBLISHED" });
    expect(await change(actor, enrolmentId, "complete")).toEqual({ status: "not_allowed", current: "ENROLLED" });
    await moveProgramme(actor, id, "start"); // starts the enrolment too
    expect(await change(actor, enrolmentId, "start")).toEqual({ status: "unchanged" });
    const at = new Date("2027-05-01T10:00:00Z");
    expect(await change(actor, enrolmentId, "complete", undefined, { ...enrolmentDeps, now: () => at })).toEqual({
      status: "changed",
      from: "IN_PROGRESS",
      to: "COMPLETED",
    });
    const e = await row(enrolmentId);
    expect(e.completedAt).toEqual(at);
    expect(e.history.map((h) => [h.previousStatus, h.newStatus, h.reason])).toEqual([
      [null, "ENROLLED", null],
      ["ENROLLED", "IN_PROGRESS", "The programme started."],
      ["IN_PROGRESS", "COMPLETED", null],
    ]);
    expect(await change(actor, enrolmentId, "withdraw", "Too late")).toEqual({ status: "not_allowed", current: "COMPLETED" });
  });

  it("needs a reason to withdraw or cancel, keeps it, and allows enrolling again", async () => {
    const actor = await staff("REGISTRAR");
    const id = await programme(await staff("ADMIN", actor.organisationId));
    const person = await participant(actor);
    const first = await enrolled(actor, id, person);
    expect(await change(actor, first.enrolmentId, "withdraw", "  ")).toMatchObject({ status: "invalid" });
    expect(await change(actor, first.enrolmentId, "withdraw", "Moved away")).toEqual({ status: "changed", from: "ENROLLED", to: "WITHDRAWN" });
    expect((await row(first.enrolmentId)).history.at(-1)).toMatchObject({ newStatus: "WITHDRAWN", reason: "Moved away" });
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: first.enrolmentId, action: "enrolment.status_changed" } });
    expect(audit).toMatchObject({ metadata: { from: "ENROLLED", to: "WITHDRAWN" }, after: { reason: "Moved away" } });
    expect(await change(actor, first.enrolmentId, "cancel", "Changed mind")).toEqual({ status: "not_allowed", current: "WITHDRAWN" });

    const again = await enrolled(actor, id, person);
    expect(again.enrolmentNumber).not.toBe(first.enrolmentNumber);
    expect((await listParticipantEnrolments(enrolmentDeps, actor, person))?.map((e) => e.status)).toEqual(["ENROLLED", "WITHDRAWN"]);
  });

  it("confirms self-enrolments into the programme's current stage", async () => {
    const actor = await staff("ADMIN");
    const id = await programme(actor);
    const person = await participant(actor);
    // Self-enrolment arrives in M3.5; until then a REGISTERED row can only come from outside the use cases.
    const e = await db.enrolment.create({
      data: { organisationId: actor.organisationId, enrolmentNumber: "E-900001", participantId: person, programmeId: id, source: "SELF", status: "REGISTERED" },
    });
    await moveProgramme(actor, id, "start");
    expect((await row(e.id)).status).toBe("REGISTERED"); // starting the programme leaves unconfirmed ones waiting
    expect(await change(actor, e.id, "confirm")).toEqual({ status: "changed", from: "REGISTERED", to: "IN_PROGRESS" });
  });

  it("treats unknown actions, ids and other organisations' enrolments as not found", async () => {
    const actor = await staff("ADMIN");
    const { enrolmentId } = await enrolled(actor, await programme(actor), await participant(actor));
    const outsider = await staff("ADMIN");
    expect(await change(actor, enrolmentId, "reopen")).toEqual({ status: "not_found" });
    expect(await change(actor, enrolmentId, "__proto__")).toEqual({ status: "not_found" });
    expect(await change(actor, "nope", "start")).toEqual({ status: "not_found" });
    expect(await change(outsider, enrolmentId, "cancel", "Not mine")).toEqual({ status: "not_found" });
    expect(await getEnrolment(enrolmentDeps, outsider, enrolmentId)).toBeNull();
    expect((await row(enrolmentId)).status).toBe("ENROLLED");
  });
});

describe("programmes and their enrolments", () => {
  it("starting a programme starts its enrolled participants and says how many", async () => {
    const actor = await staff("ADMIN");
    const id = await programme(actor);
    const people = await Promise.all([0, 1, 2].map(() => participant(actor)));
    const [a, b, c] = await Promise.all(people.map((p) => enrolled(actor, id, p)));
    await change(actor, c.enrolmentId, "cancel", "Duplicate booking");
    expect(await moveProgramme(actor, id, "start")).toMatchObject({ enrolmentsStarted: 2 });
    expect((await Promise.all([a, b, c].map((e) => row(e.enrolmentId)))).map((e) => e.status)).toEqual(["IN_PROGRESS", "IN_PROGRESS", "CANCELLED"]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: id, action: "programme.status_changed", metadata: { path: ["to"], equals: "IN_PROGRESS" } } });
    expect(audit.metadata).toEqual({ from: "PUBLISHED", to: "IN_PROGRESS", enrolmentsStarted: 2 });
  });

  it("a programme with enrolments, even cancelled ones, can't be deleted", async () => {
    const actor = await staff("ADMIN");
    const id = await programme(actor);
    const { enrolmentId } = await enrolled(actor, id, await participant(actor));
    await change(actor, enrolmentId, "cancel", "Mistake");
    expect(await deleteProgramme(programmeDeps, actor, { id }, ctx)).toEqual({ status: "has_enrolments", count: 1 });
  });
});

describe("reading enrolments", () => {
  it("lists a programme's enrolments by status, with names, to readers only", async () => {
    const admin = await staff("ADMIN");
    const id = await programme(admin);
    const people = await Promise.all([0, 1].map(() => participant(admin)));
    const [kept, gone] = await Promise.all(people.map((p) => enrolled(admin, id, p)));
    await change(admin, gone.enrolmentId, "withdraw", "Ill");

    const reader = await staff("RESULTS_OFFICER", admin.organisationId);
    const active = await listProgrammeEnrolments(enrolmentDeps, reader, id, {});
    expect(active?.items.map((e) => e.id)).toEqual([kept.enrolmentId]);
    expect(active?.items[0].participant.firstName).toMatch(/^Ann/);
    expect(active?.canManage).toBe(false);
    expect(active?.summary).toMatchObject({ active: 1, counts: { ENROLLED: 1, WITHDRAWN: 1 } });
    expect((await listProgrammeEnrolments(enrolmentDeps, reader, id, { statuses: ["WITHDRAWN"] }))?.items.map((e) => e.id)).toEqual([gone.enrolmentId]);
    expect((await getEnrolment(enrolmentDeps, reader, kept.enrolmentId))?.actions).toEqual([]);
    expect((await getEnrolment(enrolmentDeps, admin, kept.enrolmentId))?.actions).toEqual(["withdraw", "cancel"]);

    const outsider = await staff("ADMIN");
    expect(await listProgrammeEnrolments(enrolmentDeps, outsider, id, {})).toBeNull();
    await expect(listProgrammeEnrolments(enrolmentDeps, await staff("PARTICIPANT", admin.organisationId), id, {})).rejects.toThrow(ForbiddenError);
  });

  it("counts enrolments for the dashboard", async () => {
    const actor = await staff("ADMIN");
    const id = await programme(actor);
    const people = await Promise.all([0, 1, 2].map(() => participant(actor)));
    const [, , c] = await Promise.all(people.map((p) => enrolled(actor, id, p)));
    await change(actor, c.enrolmentId, "cancel", "Error");
    expect(await getEnrolmentOverview(enrolmentDeps, actor)).toEqual({ active: 2, awaitingConfirmation: 0, enrolled: 2, inProgress: 0, completed: 0 });
  });
});

describe("database constraints", () => {
  it("allow only one active enrolment per participant and programme (BR-004)", async () => {
    const actor = await staff("ADMIN");
    const id = await programme(actor);
    const person = await participant(actor);
    const { enrolmentId } = await enrolled(actor, id, person);
    const insert = (number: string, status: "ENROLLED" | "CANCELLED") =>
      db.enrolment.create({ data: { organisationId: actor.organisationId, enrolmentNumber: number, participantId: person, programmeId: id, source: "ADMIN", status } });
    await expect(insert("E-800001", "ENROLLED")).rejects.toThrow();
    await insert("E-800002", "CANCELLED"); // history doesn't block
    await db.enrolment.update({ where: { id: enrolmentId }, data: { status: "WITHDRAWN" } });
    await insert("E-800003", "ENROLLED");
  });

  it("refuse to link a participant or programme of another organisation", async () => {
    const a = await staff("ADMIN");
    const b = await staff("ADMIN");
    const id = await programme(a);
    const foreign = await participant(b);
    await expect(
      db.enrolment.create({ data: { organisationId: a.organisationId, enrolmentNumber: "E-700001", participantId: foreign, programmeId: id, source: "ADMIN", status: "ENROLLED" } }),
    ).rejects.toThrow();
  });

  it("refuse inconsistent rows", async () => {
    const actor = await staff("ADMIN");
    const { enrolmentId } = await enrolled(actor, await programme(actor), await participant(actor));
    const sql = (statement: string) => db.$executeRawUnsafe(statement, enrolmentId);
    await expect(sql(`UPDATE enrolment SET status = 'COMPLETED' WHERE id = $1`)).rejects.toThrow(/enrolment_completed_at_status/);
    await expect(sql(`UPDATE enrolment SET enrolment_number = 'X-1' WHERE id = $1`)).rejects.toThrow(/enrolment_number_format/);
    await expect(sql(`INSERT INTO enrolment_history (id, enrolment_id, previous_status, new_status) VALUES ('h1', $1, 'ENROLLED', 'WITHDRAWN')`)).rejects.toThrow(
      /enrolment_history_exit_reason/,
    );
    await expect(db.participant.delete({ where: { id: (await row(enrolmentId)).participantId } })).rejects.toThrow();
  });
});
