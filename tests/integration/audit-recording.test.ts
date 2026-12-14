import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { AuditMetadataError, recordAudit, type AuditEvent } from "@/modules/audit";
import { identityStore } from "@/modules/identity/server";
import { createOrganisation, createUser, removeFixtures } from "./support/fixtures";

afterAll(removeFixtures);

describe("recordAudit", () => {
  it("commits the audit entry together with the change it describes", async () => {
    const org = await createOrganisation();
    const actor = await createUser();
    const target = await createUser();

    await identityStore.transaction(async (r) => {
      await r.users.setStatus(target.id, "DISABLED");
      await r.audit.record({
        action: "user.status_changed",
        organisationId: org.id,
        actorId: actor.id,
        entityType: "User",
        entityId: target.id,
        metadata: { from: "ACTIVE", to: "DISABLED" },
        ip: "203.0.113.7",
      });
    });

    const entries = await db.auditLog.findMany({ where: { organisationId: org.id } });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: "user.status_changed",
      actorId: actor.id,
      entityId: target.id,
      metadata: { from: "ACTIVE", to: "DISABLED" },
      ip: "203.0.113.7",
      before: null,
      after: null,
    });
  });

  it("rolls the audit entry back when the change fails", async () => {
    const org = await createOrganisation();
    const target = await createUser();

    await expect(
      identityStore.transaction(async (r) => {
        await r.audit.record({
          action: "user.password_changed",
          organisationId: org.id,
          actorId: target.id,
          entityType: "User",
          entityId: target.id,
          metadata: {},
        });
        await r.users.setStatus("no-such-user", "DISABLED"); // fails
      }),
    ).rejects.toThrow();

    expect(await db.auditLog.count({ where: { organisationId: org.id } })).toBe(0);
  });

  it("rolls the change back when the audit metadata is not allowlisted", async () => {
    const org = await createOrganisation();
    const target = await createUser();
    const sneaky = {
      action: "user.password_changed",
      organisationId: org.id,
      actorId: target.id,
      entityType: "User",
      entityId: target.id,
      metadata: { password: "do-not-store-me" },
    } as unknown as AuditEvent;

    await expect(
      identityStore.transaction(async (r) => {
        await r.users.setStatus(target.id, "DISABLED");
        await r.audit.record(sneaky);
      }),
    ).rejects.toBeInstanceOf(AuditMetadataError);

    expect((await db.user.findUniqueOrThrow({ where: { id: target.id } })).status).toBe("ACTIVE");
    expect(await db.auditLog.count({ where: { organisationId: org.id } })).toBe(0);
  });

  it("can record a standalone event outside a transaction", async () => {
    const org = await createOrganisation();
    await recordAudit(db, {
      action: "email.delivery_failed",
      organisationId: org.id,
      actorId: null,
      entityType: "User",
      entityId: null,
      metadata: { template: "invitation" },
    });
    expect(await db.auditLog.findFirst({ where: { organisationId: org.id } })).toMatchObject({
      metadata: { template: "invitation" },
      actorId: null,
    });
  });
});
