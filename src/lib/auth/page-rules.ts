import type { Permission } from "@/lib/permissions";

/**
 * What each protected page needs, so proxy.ts can answer with a real 403 or
 * 404 before streaming starts. The pages enforce the same access themselves
 * (lib/auth/dal.ts); tests/unit/page-rules.test.ts keeps the two in step.
 */
export type PageRule = {
  /** A Next.js route path; `[param]` matches one segment. */
  route: string;
  permission?: Permission;
  /** Any administrative permission; others belong in the portal. */
  staffOnly?: true;
  /** The record the route's `[param]` names. It must exist in the actor's organisation. */
  record?: "user" | "role" | "participant" | "programme" | "enrolment" | "import";
};

export const PAGE_RULES: readonly PageRule[] = [
  { route: "/account" },
  { route: "/account/security" },
  { route: "/portal/dashboard" },
  { route: "/admin/dashboard", staffOnly: true },
  { route: "/admin/participants", permission: "participants.read" },
  { route: "/admin/participants/new", permission: "participants.create" },
  { route: "/admin/participants/[id]", permission: "participants.read", record: "participant" },
  { route: "/admin/participants/[id]/edit", permission: "participants.update", record: "participant" },
  { route: "/admin/programmes", permission: "programmes.read" },
  { route: "/admin/programmes/new", permission: "programmes.create" },
  { route: "/admin/programmes/[id]", permission: "programmes.read", record: "programme" },
  { route: "/admin/programmes/[id]/edit", permission: "programmes.update", record: "programme" },
  { route: "/admin/programmes/[id]/enrolments", permission: "enrolments.read", record: "programme" },
  { route: "/admin/programmes/[id]/enrol", permission: "enrolments.manage", record: "programme" },
  { route: "/admin/enrolments/[id]", permission: "enrolments.read", record: "enrolment" },
  // Imports need the permissions of their type (participants or enrolments), which the pages check.
  { route: "/admin/imports", staffOnly: true },
  { route: "/admin/imports/new", staffOnly: true },
  { route: "/admin/imports/[id]", staffOnly: true, record: "import" },
  { route: "/admin/users", permission: "users.manage" },
  { route: "/admin/users/new", permission: "users.manage" },
  { route: "/admin/users/[id]", permission: "users.manage", record: "user" },
  { route: "/admin/roles", permission: "users.manage" },
  { route: "/admin/roles/[key]", permission: "users.manage", record: "role" },
];

/** Ids and role keys: anything else can't name a record (and never reaches a query). */
const RECORD_ID = /^[A-Za-z0-9_-]{1,64}$/;

export type PageMatch = { rule: PageRule; recordId: string | null; validRecordId: boolean };

/** The rule for a path, or null when no protected page lives there. Literal segments win over `[param]`. */
export function matchPageRule(pathname: string): PageMatch | null {
  const segments = pathname.split("/").filter(Boolean);
  const candidates = PAGE_RULES.filter(({ route }) => {
    const parts = route.split("/").filter(Boolean);
    return parts.length === segments.length && parts.every((part, i) => part.startsWith("[") || part === segments[i]);
  });
  const rule = candidates.find((c) => !c.route.includes("[")) ?? candidates[0];
  if (!rule) return null;
  const recordId = rule.record ? segments[rule.route.split("/").filter(Boolean).findIndex((part) => part.startsWith("["))] : null;
  return { rule, recordId, validRecordId: recordId === null || RECORD_ID.test(recordId) };
}
