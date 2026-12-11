import { describe, expect, it } from "vitest";
import {
  assertConnectedToTestDatabase,
  assertTestDatabaseUrl,
} from "../integration/support/test-database";

describe("integration test database guard", () => {
  it("accepts a URL for certifyhub_test", () => {
    const url = "postgresql://u:p@localhost:5433/certifyhub_test";
    expect(assertTestDatabaseUrl(url)).toBe(url);
    expect(assertTestDatabaseUrl(`${url}?schema=public`)).toBe(`${url}?schema=public`);
  });

  it("refuses to run without an explicit URL (no fallback)", () => {
    expect(() => assertTestDatabaseUrl(undefined)).toThrow(/not set/);
    expect(() => assertTestDatabaseUrl("  ")).toThrow(/not set/);
  });

  it.each([
    "postgresql://u:p@localhost:5433/certifyhub",
    "postgresql://u:p@localhost:5433/certifyhub_test_copy",
    "postgresql://u:p@localhost:5433/my_certifyhub_test",
    "postgresql://u:p@localhost:5433/",
  ])("refuses %s", (url) => {
    expect(() => assertTestDatabaseUrl(url)).toThrow(/Refusing/);
  });

  it("refuses non-PostgreSQL and malformed URLs", () => {
    expect(() => assertTestDatabaseUrl("mysql://u:p@localhost/certifyhub_test")).toThrow(/PostgreSQL/);
    expect(() => assertTestDatabaseUrl("not a url")).toThrow(/valid URL/);
  });

  it("checks the database the server actually connected to", () => {
    expect(() => assertConnectedToTestDatabase("certifyhub_test")).not.toThrow();
    expect(() => assertConnectedToTestDatabase("certifyhub")).toThrow(/Aborting/);
  });
});
