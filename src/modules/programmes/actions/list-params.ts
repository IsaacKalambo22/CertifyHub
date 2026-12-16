import type { ProgrammeStatus } from "../domain/programme";

/**
 * The list's filters as they appear in its URL. Codes and titles aren't
 * personal data, so unlike the participant search the term can be in the URL.
 */
export const PROGRAMME_STATUS_FILTERS = {
  "": { label: "All but archived", statuses: undefined },
  draft: { label: "Draft", statuses: ["DRAFT"] },
  published: { label: "Published", statuses: ["PUBLISHED"] },
  in_progress: { label: "In progress", statuses: ["IN_PROGRESS"] },
  completed: { label: "Completed", statuses: ["COMPLETED"] },
  archived: { label: "Archived", statuses: ["ARCHIVED"] },
  all: { label: "All, with archived", statuses: ["DRAFT", "PUBLISHED", "IN_PROGRESS", "COMPLETED", "ARCHIVED"] },
} as const satisfies Record<string, { label: string; statuses: readonly ProgrammeStatus[] | undefined }>;

export type ProgrammeListParams = { q: string; status: keyof typeof PROGRAMME_STATUS_FILTERS; page: number };

export const parseProgrammeListParams = (raw: Record<string, unknown>): ProgrammeListParams => ({
  q: typeof raw.q === "string" ? raw.q.replace(/\p{Cc}/gu, " ").trim().slice(0, 100) : "",
  status: typeof raw.status === "string" && Object.hasOwn(PROGRAMME_STATUS_FILTERS, raw.status) ? (raw.status as ProgrammeListParams["status"]) : "",
  page: typeof raw.page === "string" && /^[0-9]{1,6}$/.test(raw.page) ? Math.max(1, Number(raw.page)) : 1,
});

export function programmeListHref({ q, status, page }: ProgrammeListParams): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (status) params.set("status", status);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/programmes?${query}` : "/admin/programmes";
}
