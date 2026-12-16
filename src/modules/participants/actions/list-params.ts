import type { ParticipantStatus } from "../domain/participant";

/** The directory's filters as they appear in its URL. The search term itself is never among them (search-cookie.ts). */
export const STATUS_FILTERS = {
  "": { label: "Active and inactive", statuses: undefined },
  active: { label: "Active", statuses: ["ACTIVE"] },
  inactive: { label: "Inactive", statuses: ["INACTIVE"] },
  archived: { label: "Archived", statuses: ["ARCHIVED"] },
  all: { label: "All, with archived", statuses: ["ACTIVE", "INACTIVE", "ARCHIVED"] },
} as const satisfies Record<string, { label: string; statuses: readonly ParticipantStatus[] | undefined }>;
export const EMAIL_FILTERS = { "": "Any", with: "With email", without: "Without email" } as const;

export type ListParams = {
  searching: boolean;
  status: keyof typeof STATUS_FILTERS;
  email: keyof typeof EMAIL_FILTERS;
  page: number;
};

const oneOf = <T extends string>(options: Record<T, unknown>, value: unknown): T =>
  typeof value === "string" && Object.hasOwn(options, value) ? (value as T) : ("" as T);

export const parseListParams = (raw: Record<string, unknown>): ListParams => ({
  searching: raw.search === "1",
  status: oneOf(STATUS_FILTERS, raw.status),
  email: oneOf(EMAIL_FILTERS, raw.email),
  page: typeof raw.page === "string" && /^[0-9]{1,6}$/.test(raw.page) ? Math.max(1, Number(raw.page)) : 1,
});

export function listHref({ searching, status, email, page }: ListParams): string {
  const params = new URLSearchParams();
  if (searching) params.set("search", "1");
  if (status) params.set("status", status);
  if (email) params.set("email", email);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/participants?${query}` : "/admin/participants";
}
