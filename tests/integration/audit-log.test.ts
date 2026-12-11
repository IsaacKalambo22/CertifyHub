import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { createOrganisation, createUser, removeFixtures } from "./support/fixtures";

afterAll(removeFixtures);

// The AuditLog model exists; writing audit events from use cases arrives in Milestone 2.
// These tests pin down the table's persistence and integrity guarantees.
describe("audit_log", () => {
  it("persists an entry with defaults for metadata and timestamp", async () => {
    const org = await createOrganisation();
    const actor = await createUser();
    const entry = await db.auditLog.create({
      data: {
        organisationId: org.id,
        actorId: actor.id,
        action: "user.updated",
        entityType: "User",
        entityId: actor.id,
        before: { status: "ACTIVE" },
        after: { status: "DISABLED" },
      },
    });

    const stored = await db.auditLog.findUniqueOrThrow({ where: { id: entry.id } });
    expect(stored.metadata).toEqual({});
    expect(stored.at).toBeInstanceOf(Date);
    expect(stored.before).toEqual({ status: "ACTIVE" });
    expect(stored.after).toEqual({ status: "DISABLED" });
  });

  it("requires an existing organisation", async () => {
    await expect(
      db.auditLog.create({ data: { organisationId: "no-such-org", action: "x", entityType: "User" } }),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("keeps the entry when its actor is deleted (actor becomes null)", async () => {
    const org = await createOrganisation();
    const actor = await createUser();
    const entry = await db.auditLog.create({
      data: { organisationId: org.id, actorId: actor.id, action: "user.created", entityType: "User" },
    });

    await db.user.delete({ where: { id: actor.id } });

    const stored = await db.auditLog.findUniqueOrThrow({ where: { id: entry.id } });
    expect(stored.actorId).toBeNull();
    expect(stored.action).toBe("user.created");
  });

  it("prevents deleting an organisation that still has audit history", async () => {
    const org = await createOrganisation();
    await db.auditLog.create({ data: { organisationId: org.id, action: "org.created", entityType: "Organisation" } });
    await expect(db.organisation.delete({ where: { id: org.id } })).rejects.toThrow();
    expect(await db.organisation.count({ where: { id: org.id } })).toBe(1);
  });

  it("returns an organisation's history newest first, scoped to that organisation", async () => {
    const orgA = await createOrganisation();
    const orgB = await createOrganisation();
    const base = Date.now();
    for (const [i, org] of [orgA, orgA, orgB].entries()) {
      await db.auditLog.create({
        data: { organisationId: org.id, action: `a.${i}`, entityType: "Test", at: new Date(base + i * 1000) },
      });
    }

    const history = await db.auditLog.findMany({ where: { organisationId: orgA.id }, orderBy: { at: "desc" } });
    expect(history.map((h) => h.action)).toEqual(["a.1", "a.0"]);
  });
});
