import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { matchPageRule, PAGE_RULES } from "@/lib/auth/page-rules";

/** Route path → source, for every page in the protected route groups. */
function protectedPages(): Map<string, string> {
  const pages = new Map<string, string>();
  for (const group of ["(admin)", "(portal)", "(account)"]) {
    const root = `src/app/${group}`;
    for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      if (file.endsWith("page.tsx")) pages.set(`/${file.replace(/\/page\.tsx$/, "")}`, readFileSync(`${root}/${file}`, "utf8"));
    }
  }
  return pages;
}

describe("page rules", () => {
  it("cover exactly the pages that exist", () => {
    expect(PAGE_RULES.map((r) => r.route).sort()).toEqual([...protectedPages().keys()].sort());
  });

  it("ask for the same permission as the page itself", () => {
    for (const [route, source] of protectedPages()) {
      const enforced = source.match(/requirePermissionForPage\("([^"]+)"\)/)?.[1];
      expect([route, PAGE_RULES.find((r) => r.route === route)?.permission]).toEqual([route, enforced]);
      expect(source, route).toMatch(/require(Actor|Permission)ForPage\(/);
    }
  });

  it("match literal segments before parameters", () => {
    expect(matchPageRule("/admin/users/new")?.rule.route).toBe("/admin/users/new");
    expect(matchPageRule("/admin/users/abc")).toMatchObject({ rule: { route: "/admin/users/[id]" }, recordId: "abc", validRecordId: true });
    expect(matchPageRule("/admin/participants/new")?.recordId).toBeNull();
    expect(matchPageRule("/admin/participants/abc/edit")).toMatchObject({ rule: { permission: "participants.update" }, recordId: "abc" });
    expect(matchPageRule("/admin/nope")).toBeNull();
  });

  it.each(["%00", "a%2Fb", "a.b", "x".repeat(65)])("treat %s as no record", (id) => {
    expect(matchPageRule(`/admin/users/${id}`)?.validRecordId).toBe(false);
  });
});
