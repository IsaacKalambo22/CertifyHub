import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { ForbiddenError } from "@/lib/errors";
import type { RoleKey } from "@/lib/permissions";
import { listAuditEntries, listRecentActivity } from "@/modules/audit";
import type { ParticipantStatus } from "@/modules/participants";
import {
  createParticipant,
  getParticipant,
  getParticipantHistory,
  getParticipantOverview,
  listParticipants,
  participantDeps as deps,
  PARTICIPANTS_PAGE_SIZE,
  setParticipantStatus,
  updateParticipant,
  type DuplicateOverride,
} from "@/modules/participants/server";
import { assignRole, createOrganisation, createUser, removeFixtures } from "./support/fixtures";

afterAll(removeFixtures);

const ctx = { ip: null };
const PERSONAL = { gender: "FEMALE", dateOfBirth: "1999-04-03", nationality: "MW", address: "Secret Street 1" };

async function staff(role: RoleKey, organisationId?: string) {
  const orgId = organisationId ?? (await createOrganisation()).id;
  const user = await createUser();
  await assignRole(user.id, role, orgId);
  return { userId: user.id, organisationId: orgId };
}
type Actor = Awaited<ReturnType<typeof staff>>;

const unique = (label = "Name") => label + randomUUID().slice(0, 8).replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]);

const add = (actor: Actor, over: object = {}, override?: DuplicateOverride) =>
  createParticipant(deps, actor, { firstName: unique("First"), lastName: unique("Last"), ...over }, ctx, override);

async function added(actor: Actor, over: object = {}, override?: DuplicateOverride) {
  const result = await add(actor, over, override);
  if (result.status !== "created") throw new Error(`Not created: ${JSON.stringify(result)}`);
  return result;
}

const row = (id: string) => db.participant.findUniqueOrThrow({ where: { id } });
const audit = (entityId: string) => db.auditLog.findMany({ where: { entityId }, orderBy: [{ at: "asc" }, { id: "asc" }] });

/** Edits the record as it stands, changing only `over`. */
async function edit(actor: Actor, id: string, over: object, options: { expectedUpdatedAt?: string; override?: DuplicateOverride } = {}) {
  const current = await row(id);
  const values = { ...current, dateOfBirth: current.dateOfBirth?.toISOString().slice(0, 10), ...over };
  const expectedUpdatedAt = options.expectedUpdatedAt ?? current.updatedAt.toISOString();
  return updateParticipant(deps, actor, { id, expectedUpdatedAt, values }, ctx, options.override);
}

const setStatus = (actor: Actor, id: string, status: ParticipantStatus) => setParticipantStatus(deps, actor, { id, status }, ctx);

describe("participant numbers", () => {
  it("count up from P-000001 in each organisation separately", async () => {
    const a = await staff("REGISTRAR");
    const b = await staff("REGISTRAR");
    expect((await added(a)).participantNumber).toBe("P-000001");
    expect((await added(a)).participantNumber).toBe("P-000002");
    expect((await added(b)).participantNumber).toBe("P-000001");
    expect((await added(a)).participantNumber).toBe("P-000003");
  });

  it("stay unique and without gaps when many are allocated at once, by several people, in two organisations", async () => {
    const orgs = [await createOrganisation(), await createOrganisation()];
    const actors = await Promise.all(orgs.flatMap((o) => [0, 1, 2, 3].map(() => staff("REGISTRAR", o.id))));
    const results = await Promise.all(actors.flatMap((actor) => Array.from({ length: 4 }, async () => ({ org: actor.organisationId, ...(await added(actor)) }))));
    for (const org of orgs) {
      const numbers = results.filter((r) => r.org === org.id).map((r) => r.participantNumber).sort();
      expect(numbers).toEqual(Array.from({ length: 16 }, (_, i) => `P-${String(i + 1).padStart(6, "0")}`));
    }
  });

  it("are never reused, whatever happens to the records", async () => {
    const actor = await staff("REGISTRAR");
    const first = await added(actor);
    const last = await added(actor);
    await setStatus(actor, last.id, "ARCHIVED");
    expect((await added(actor)).participantNumber).toBe("P-000003");
    // Even with rows missing, the counter doesn't look at them (a count or a maximum would now repeat a number).
    await db.participant.deleteMany({ where: { organisationId: actor.organisationId, id: { not: first.id } } });
    expect((await added(actor)).participantNumber).toBe("P-000004");
  });

  it("are not used up by rejected forms", async () => {
    const actor = await staff("REGISTRAR");
    const email = `${unique("a")}@it.certifyhub.test`;
    await added(actor, { email });
    expect((await add(actor, { email })).status).toBe("email_in_use");
    expect((await add(actor, { firstName: "" })).status).toBe("invalid");
    expect((await added(actor)).participantNumber).toBe("P-000002");
  });
});

describe("email", () => {
  it("is optional, stored lower-case and unique ignoring case", async () => {
    const actor = await staff("REGISTRAR");
    await added(actor);
    await added(actor);
    const owner = await added(actor, { email: "Mary.Banda@It.CertifyHub.Test" });
    expect((await row(owner.id)).email).toBe("mary.banda@it.certifyhub.test");
    expect(await add(actor, { email: "MARY.BANDA@it.certifyhub.test" })).toEqual({
      status: "email_in_use",
      by: { id: owner.id, participantNumber: owner.participantNumber, status: "ACTIVE" },
    });
  });

  it("belongs to one organisation's directory: the same address can be in another", async () => {
    const email = "shared@it.certifyhub.test";
    await added(await staff("REGISTRAR"), { email });
    await added(await staff("REGISTRAR"), { email });
  });

  it("stays reserved by an archived participant, and is checked on edits", async () => {
    const actor = await staff("REGISTRAR");
    const archived = await added(actor, { email: "gone@it.certifyhub.test" });
    await setStatus(actor, archived.id, "ARCHIVED");
    const other = await added(actor);
    expect(await edit(actor, other.id, { email: "GONE@it.certifyhub.test" })).toMatchObject({ status: "email_in_use", by: { id: archived.id, status: "ARCHIVED" } });
    expect((await row(other.id)).email).toBeNull();
  });

  it("goes to exactly one of several simultaneous registrations", async () => {
    const actor = await staff("REGISTRAR");
    const second = await staff("REGISTRAR", actor.organisationId);
    const results = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => add(i % 2 ? actor : second, { email: i % 2 ? "race@it.certifyhub.test" : "RACE@it.certifyhub.test" })));
    expect(results.map((r) => r.status).sort()).toEqual(["created", ...Array(5).fill("email_in_use")]);
  });

  it("is enforced by the database too", async () => {
    const actor = await staff("REGISTRAR");
    const { id } = await added(actor, { email: "db@it.certifyhub.test" });
    const copy = { ...(await row(id)), id: undefined };
    const insert = (over: object) => db.participant.create({ data: { ...copy, participantNumber: "P-900000", ...over } });
    await expect(insert({})).rejects.toMatchObject({ code: "P2002" });
    await expect(insert({ email: "DB@it.certifyhub.test" })).rejects.toThrow(/participant_email_normalised/);
    await expect(insert({ email: null, participantNumber: "P-000001" })).rejects.toMatchObject({ code: "P2002" });
    await expect(insert({ email: null, participantNumber: "7" })).rejects.toThrow(/participant_number_format/);
    await expect(insert({ email: null, phone: "0999 123" })).rejects.toThrow(/participant_phone_normalised/);
    await expect(db.organisation.delete({ where: { id: actor.organisationId } })).rejects.toMatchObject({ code: "P2003" });
  });
});

describe("possible duplicates", () => {
  const twin = () => ({ firstName: unique("Mary"), lastName: unique("Banda"), dateOfBirth: "2000-05-06" });

  it("stop the save until staff override them with a reason, which is audited", async () => {
    const actor = await staff("REGISTRAR");
    const person = twin();
    const first = await added(actor, person);
    const again = { ...person, firstName: person.firstName.toUpperCase() };

    const warned = await add(actor, again);
    expect(warned).toMatchObject({ status: "possible_duplicates", matches: [{ id: first.id, participantNumber: "P-000001", rules: ["NAME_AND_DATE_OF_BIRTH"] }] });
    expect(JSON.stringify(warned)).not.toContain(person.dateOfBirth);
    for (const reason of ["", "   ", "no", "x".repeat(501)]) {
      expect(await add(actor, again, { acknowledgedIds: [first.id], reason })).toMatchObject({ status: "possible_duplicates", reasonError: expect.any(String) });
    }
    expect(await add(actor, again, { acknowledgedIds: ["someone-else"], reason: "Checked both passports" })).toMatchObject({ status: "possible_duplicates" });
    expect(await db.participant.count({ where: { organisationId: actor.organisationId } })).toBe(1);

    const second = await added(actor, again, { acknowledgedIds: [first.id], reason: " Cousins, checked in person " });
    const entries = await audit(second.id);
    expect(entries.map((e) => e.action).sort()).toEqual(["participant.created", "participant.duplicate_overridden"]);
    expect(entries.find((e) => e.action === "participant.duplicate_overridden")).toMatchObject({
      actorId: actor.userId,
      metadata: { matches: [{ participantId: first.id, rules: ["NAME_AND_DATE_OF_BIRTH"] }] },
      after: { reason: "Cousins, checked in person" },
    });
    // Never merged: both records exist, and the first is untouched.
    expect(await audit(first.id)).toHaveLength(1);
  });

  it("match on last name and phone, with or without the country code", async () => {
    const actor = await staff("REGISTRAR");
    const lastName = unique("Phiri");
    const first = await added(actor, { lastName, phone: "0999 123 456" });
    expect(await add(actor, { lastName, phone: "+265 999 123 456" })).toMatchObject({ status: "possible_duplicates", matches: [{ id: first.id, rules: ["LAST_NAME_AND_PHONE"] }] });
    await added(actor, { lastName, phone: "+265 999 123 457" });
    await added(actor, { phone: "0999 123 456" });
  });

  it("include archived participants but nobody from another organisation", async () => {
    const actor = await staff("REGISTRAR");
    const other = await staff("REGISTRAR");
    const person = twin();
    await added(other, person);
    const first = await added(actor, person); // no warning about the other organisation's record
    await setStatus(actor, first.id, "ARCHIVED");
    expect(await add(actor, person)).toMatchObject({ status: "possible_duplicates", matches: [{ id: first.id, status: "ARCHIVED" }] });
  });

  it("warn everyone but the first when the same person is registered at the same moment", async () => {
    const actors = [await staff("REGISTRAR")];
    actors.push(await staff("REGISTRAR", actors[0].organisationId), await staff("REGISTRAR", actors[0].organisationId));
    const person = twin();
    const results = await Promise.all(actors.map((a) => add(a, person)));
    expect(results.map((r) => r.status).sort()).toEqual(["created", "possible_duplicates", "possible_duplicates"]);
  });

  it("are checked on edits that could cause one, and not on others", async () => {
    const actor = await staff("REGISTRAR");
    const person = twin();
    const first = await added(actor, person);
    const second = await added(actor, { ...person, dateOfBirth: "2001-01-01" });
    expect(await edit(actor, second.id, { dateOfBirth: person.dateOfBirth })).toMatchObject({ status: "possible_duplicates", matches: [{ id: first.id }] });
    const override = { acknowledgedIds: [first.id], reason: "Different people" };
    expect(await edit(actor, second.id, { dateOfBirth: person.dateOfBirth }, { override })).toEqual({ status: "updated", fields: ["dateOfBirth"] });
    expect((await audit(second.id)).map((e) => e.action)).toContain("participant.duplicate_overridden");
    expect(await edit(actor, second.id, { address: "New address" })).toEqual({ status: "updated", fields: ["address"] });
  });
});

describe("editing", () => {
  it("audits exactly the changed fields, with old and new values", async () => {
    const actor = await staff("REGISTRAR");
    const { id, participantNumber } = await added(actor, { ...PERSONAL, email: "old@it.certifyhub.test" });
    expect(await edit(actor, id, { email: "NEW@it.certifyhub.test", address: "", dateOfBirth: "1999-04-04" })).toMatchObject({ status: "updated" });
    const entry = (await audit(id)).find((e) => e.action === "participant.updated");
    expect(entry).toMatchObject({
      actorId: actor.userId,
      organisationId: actor.organisationId,
      metadata: { fields: ["email", "dateOfBirth", "address"] },
      before: { email: "old@it.certifyhub.test", dateOfBirth: "1999-04-03", address: "Secret Street 1" },
      after: { email: "new@it.certifyhub.test", dateOfBirth: "1999-04-04", address: null },
    });
    expect(await row(id)).toMatchObject({ participantNumber, email: "new@it.certifyhub.test", address: null, updatedById: actor.userId });
    expect((await listParticipants(deps, actor, { query: "new@it" })).total).toBe(1);
    expect((await listParticipants(deps, actor, { query: "old@it" })).total).toBe(0);
  });

  it("writes nothing when nothing changed", async () => {
    const actor = await staff("REGISTRAR");
    const { id } = await added(actor, PERSONAL);
    expect(await edit(actor, id, {})).toEqual({ status: "unchanged" });
    expect(await audit(id)).toHaveLength(1);
  });

  it("refuses to overwrite someone else's newer change, also when both save at once", async () => {
    const actor = await staff("REGISTRAR");
    const colleague = await staff("REGISTRAR", actor.organisationId);
    const { id } = await added(actor);
    const expectedUpdatedAt = (await row(id)).updatedAt.toISOString();
    const results = await Promise.all([
      edit(actor, id, { address: "From one" }, { expectedUpdatedAt }),
      edit(colleague, id, { address: "From two" }, { expectedUpdatedAt }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["conflict", "updated"]);
  });

  it("rolls back the change when its audit entry can't be written", async () => {
    const actor = await staff("REGISTRAR");
    const { id } = await added(actor, { address: "Before" });
    const broken = {
      ...deps,
      store: {
        repositories: deps.store.repositories,
        transaction: <T,>(work: (r: typeof deps.store.repositories) => Promise<T>) =>
          deps.store.transaction((r) => work({ ...r, audit: { record: () => Promise.reject(new Error("audit down")) } })),
      },
    };
    const current = await row(id);
    const values = { firstName: current.firstName, lastName: current.lastName, address: "After" };
    await expect(updateParticipant(broken, actor, { id, expectedUpdatedAt: current.updatedAt.toISOString(), values }, ctx)).rejects.toThrow("audit down");
    await expect(createParticipant(broken, actor, values, ctx)).rejects.toThrow("audit down");
    expect((await row(id)).address).toBe("Before");
    expect((await added(actor)).participantNumber).toBe("P-000002"); // the failed registration left no record and no number
  });
});

describe("status", () => {
  it("moves between active, inactive and archived, and keeps everything else", async () => {
    const actor = await staff("REGISTRAR");
    const { id } = await added(actor, { ...PERSONAL, email: "keep@it.certifyhub.test" });
    const before = await row(id);
    expect(await setStatus(actor, id, "INACTIVE")).toEqual({ status: "changed", from: "ACTIVE", to: "INACTIVE" });
    expect(await setStatus(actor, id, "INACTIVE")).toEqual({ status: "unchanged" });
    expect(await setStatus(actor, id, "ARCHIVED")).toMatchObject({ status: "changed" });
    expect(await setStatus(actor, id, "INACTIVE")).toEqual({ status: "not_allowed", from: "ARCHIVED" });
    expect(await edit(actor, id, { address: "No" })).toEqual({ status: "archived" });
    const archived = await row(id);
    expect(archived).toEqual({ ...before, status: "ARCHIVED", updatedAt: archived.updatedAt });
    expect(await setStatus(actor, id, "ACTIVE")).toMatchObject({ status: "changed", from: "ARCHIVED" });
    expect((await audit(id)).filter((e) => e.action === "participant.status_changed").map((e) => e.metadata)).toEqual([
      { from: "ACTIVE", to: "INACTIVE" },
      { from: "INACTIVE", to: "ARCHIVED" },
      { from: "ARCHIVED", to: "ACTIVE" },
    ]);
  });
});

describe("organisation isolation", () => {
  it("makes another organisation's participant not found everywhere, and never changes it", async () => {
    const owner = await staff("ADMIN");
    const intruder = await staff("SUPER_ADMIN");
    const { id } = await added(owner, { ...PERSONAL, email: "isolated@it.certifyhub.test" });
    const before = await row(id);

    expect(await getParticipant(deps, intruder, id)).toBeNull();
    expect(await getParticipantHistory(deps, intruder, id)).toEqual([]);
    expect(await edit(intruder, id, { address: "Hijacked" })).toEqual({ status: "not_found" });
    for (const status of ["INACTIVE", "ARCHIVED"] as const) expect(await setStatus(intruder, id, status)).toEqual({ status: "not_found" });
    expect((await listParticipants(deps, intruder, { query: "isolated" })).total).toBe(0);
    expect((await getParticipantOverview(deps, intruder)).current).toBe(0);
    expect(await listRecentActivity(intruder.organisationId, 10)).toEqual([]);

    expect(await row(id)).toEqual(before);
    expect(await audit(id)).toHaveLength(1);
  });

  it("uses permissions from the organisation being worked in only", async () => {
    const actor = await staff("REGISTRAR");
    const elsewhere = { ...actor, organisationId: (await createOrganisation()).id };
    await expect(add(elsewhere)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listParticipants(deps, elsewhere, {})).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("holds in the repository as well, if a use case ever forgot to look first", async () => {
    const owner = await staff("REGISTRAR");
    const other = (await createOrganisation()).id;
    const { id } = await added(owner, PERSONAL);
    const { participants } = deps.store.repositories;
    expect(await participants.find(other, id)).toBeNull();
    expect(await participants.findPersonalDetails(other, id)).toBeNull();
    expect(await deps.store.transaction((r) => r.participants.lock(other, id))).toBeNull();
    await expect(participants.setStatus(other, id, "ARCHIVED", owner.userId)).rejects.toThrow();
    expect((await row(id)).status).toBe("ACTIVE");
  });
});

describe("permissions", () => {
  it("are needed for every operation and re-read from the database", async () => {
    const registrar = await staff("REGISTRAR");
    const officer = await staff("RESULTS_OFFICER", registrar.organisationId);
    const participant = await staff("PARTICIPANT", registrar.organisationId);
    const { id } = await added(registrar);

    await expect(add(officer)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(edit(officer, id, { address: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setStatus(officer, id, "ARCHIVED")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getParticipantHistory(deps, officer, id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getParticipantHistory(deps, registrar, id)).rejects.toBeInstanceOf(ForbiddenError); // no audit.read
    for (const read of [() => listParticipants(deps, participant, {}), () => getParticipant(deps, participant, id), () => getParticipantOverview(deps, participant)]) {
      await expect(read()).rejects.toBeInstanceOf(ForbiddenError);
    }

    await db.userRole.deleteMany({ where: { userId: registrar.userId } });
    await expect(add(registrar)).rejects.toBeInstanceOf(ForbiddenError);
    await db.user.update({ where: { id: officer.userId }, data: { status: "DISABLED" } });
    await expect(listParticipants(deps, officer, {})).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("return personal details only with participants.update", async () => {
    const registrar = await staff("REGISTRAR");
    const { id } = await added(registrar, PERSONAL);
    expect((await getParticipant(deps, registrar, id))?.personal).toEqual(PERSONAL);

    for (const role of ["RESULTS_OFFICER", "CERTIFICATION_OFFICER", "PROGRAMME_MANAGER"] as const) {
      const reader = await staff(role, registrar.organisationId);
      const view = await getParticipant(deps, reader, id);
      expect(view).toMatchObject({ personal: null, canUpdate: false });
      const everything = JSON.stringify([view, await listParticipants(deps, reader, {}), await getParticipantOverview(deps, reader)]);
      for (const value of [PERSONAL.dateOfBirth, PERSONAL.address]) expect(everything).not.toContain(value);
      for (const key of ["dateOfBirth", "gender", "nationality", "address"]) expect(everything).not.toContain(key);
    }
  });
});

describe("audit views", () => {
  it("show old and new values to those who may edit, and hide personal ones from other auditors", async () => {
    const admin = await staff("ADMIN");
    const { id } = await added(admin, PERSONAL);
    await edit(admin, id, { address: "Hidden Road 2", phone: "0999123456" });

    const full = (await getParticipantHistory(deps, admin, id)).find((e) => e.action === "participant.updated");
    expect(full?.changes).toEqual([
      { field: "phone", hidden: false, before: null, after: "0999123456" },
      { field: "address", hidden: false, before: "Secret Street 1", after: "Hidden Road 2" },
    ]);

    // No built-in role reads the audit log without editing participants, so this test builds one.
    const auditor = await createUser();
    const permissions = await db.permission.findMany({ where: { key: { in: ["audit.read", "participants.read"] } } });
    const role = await db.role.create({ data: { key: `IT_${randomUUID()}`, name: "Auditor", permissions: { create: permissions.map((p) => ({ permissionId: p.id })) } } });
    try {
      await db.userRole.create({ data: { userId: auditor.id, roleId: role.id, organisationId: admin.organisationId } });
      const history = await getParticipantHistory(deps, { userId: auditor.id, organisationId: admin.organisationId }, id);
      expect(history.find((e) => e.action === "participant.updated")?.changes).toContainEqual({ field: "address", hidden: true });
      expect(JSON.stringify(history)).not.toMatch(/Hidden Road|Secret Street/);
    } finally {
      await db.role.delete({ where: { id: role.id } });
    }
  });

  it("keep names, values and reasons out of the dashboard feed and the per-user activity", async () => {
    const admin = await staff("ADMIN");
    const person = { firstName: unique("Mary"), lastName: unique("Banda"), dateOfBirth: "2000-05-06", address: "Secret Street 1", email: "feed@it.certifyhub.test" };
    const first = await added(admin, person);
    await added(admin, { ...person, email: null }, { acknowledgedIds: [first.id], reason: "They are twins" });
    await edit(admin, first.id, { address: "Hidden Road 2" });

    const feed = await listRecentActivity(admin.organisationId, 10);
    expect(feed.find((e) => e.action === "participant.updated")?.subject).toEqual({ kind: "participant", id: first.id, participantNumber: "P-000001" });
    const activity = await listAuditEntries({ organisationId: admin.organisationId, actorId: admin.userId });
    expect(activity.length).toBeGreaterThanOrEqual(4);
    const text = JSON.stringify([feed, activity]);
    for (const secret of [person.firstName, person.lastName, person.email, person.dateOfBirth, "Secret Street", "Hidden Road", "twins"]) expect(text).not.toContain(secret);
  });
});

describe("the directory", () => {
  it("finds people by any part of their name, email or number, ignoring accents and order", async () => {
    const actor = await staff("REGISTRAR");
    const zoe = await added(actor, { firstName: "Zoë", middleName: "Ann", lastName: "O’Neil-Banda", email: "z_99@it.certifyhub.test" });
    await added(actor, { firstName: "Peter", lastName: "Banda", email: "zx99@it.certifyhub.test", phone: "0888777666", address: "Findme Lane" });
    const find = async (query: string) => (await listParticipants(deps, actor, { query })).items.map((p) => p.id);

    for (const query of ["zoe", "ZOË", "o'neil", "oneil zoe", "neil-banda", "p-000001", "Z_99@", "  ann   BANDA "]) {
      expect([query, await find(query)]).toEqual([query, [zoe.id]]);
    }
    expect(await find("banda")).toHaveLength(2);
    // Wildcards are literal, control characters harmless, and personal details and phones not searchable.
    for (const query of ["%", "z_9%", "\\", "\u0000zoe\u0000x", "findme", "0888777666", "nobody"]) expect([query, await find(query)]).toEqual([query, []]);
  });

  it("filters by status and email, hides archived by default, and sorts by last name", async () => {
    const actor = await staff("REGISTRAR");
    const c = await added(actor, { lastName: "Chirwa", email: "c@it.certifyhub.test" });
    const a = await added(actor, { lastName: "álvarez" });
    const b = await added(actor, { lastName: "Banda" });
    const z = await added(actor, { lastName: "Zulu" });
    await setStatus(actor, b.id, "INACTIVE");
    await setStatus(actor, z.id, "ARCHIVED");
    const ids = async (filter: Parameters<typeof listParticipants>[2]) => (await listParticipants(deps, actor, filter)).items.map((p) => p.id);

    expect(await ids({})).toEqual([a.id, b.id, c.id]);
    expect(await ids({ statuses: ["INACTIVE"] })).toEqual([b.id]);
    expect(await ids({ statuses: ["ARCHIVED"] })).toEqual([z.id]);
    expect(await ids({ hasEmail: true })).toEqual([c.id]);
    expect(await ids({ hasEmail: false, statuses: ["ACTIVE"] })).toEqual([a.id]);
    expect(await getParticipantOverview(deps, actor)).toEqual({ current: 3, active: 2, inactive: 1, archived: 1, withoutEmail: 2, addedRecently: 4 });
  });

  it("pages without repeating or losing anyone, and stays on an existing page", async () => {
    const actor = await staff("REGISTRAR");
    const total = PARTICIPANTS_PAGE_SIZE + 3;
    const columns = { organisationId: actor.organisationId, firstName: "Same", lastName: "Name", nameKey: "same name", lastNameKey: "name" };
    await db.participant.createMany({
      data: Array.from({ length: total }, (_, i) => ({ ...columns, participantNumber: `P-${String(i + 1).padStart(6, "0")}`, searchText: "same name" })),
    });
    const first = await listParticipants(deps, actor, { page: 1 });
    const second = await listParticipants(deps, actor, { page: 2 });
    expect([first.total, first.pageCount, first.items.length, second.items.length]).toEqual([total, 2, PARTICIPANTS_PAGE_SIZE, 3]);
    expect(new Set([...first.items, ...second.items].map((p) => p.id)).size).toBe(total);
    for (const [asked, got] of [[99, 2], [0, 1], [-5, 1], [Number.NaN, 1]]) expect((await listParticipants(deps, actor, { page: asked })).page).toBe(got);
  });
});
