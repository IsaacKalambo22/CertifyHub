import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { db } from "@/infrastructure/database/client";
import { TEST_DATABASE_NAME } from "./support/test-database";

describe("test database", () => {
  it("is connected to certifyhub_test, never the development database", async () => {
    const [{ db: name }] = await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    expect(name).toBe(TEST_DATABASE_NAME);
  });

  it("has every migration in prisma/migrations applied, and nothing else", async () => {
    const onDisk = readdirSync(join(process.cwd(), "prisma/migrations"), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    const applied = await db.$queryRaw<{ migration_name: string }[]>`
      SELECT migration_name FROM _prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
      ORDER BY migration_name`;
    expect(applied.map((m) => m.migration_name)).toEqual(onDisk);
  });
});
