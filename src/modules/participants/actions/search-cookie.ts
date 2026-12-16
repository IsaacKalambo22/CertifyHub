import "server-only";
import { cookies } from "next/headers";
import { env } from "@/config/env";

/**
 * A directory search is usually someone's name or email, so it stays out of
 * the URL (history, proxy logs, shared links). The browser keeps it in a
 * short-lived HttpOnly cookie that only the participants pages receive. It
 * applies only while the URL says `?search=1`, so plain links show everyone.
 */
const NAME = "ch_participant_search";
const OPTIONS = { httpOnly: true, sameSite: "lax", secure: env.NODE_ENV === "production", path: "/admin/participants" } as const;

export async function readSearchTerm(): Promise<string | undefined> {
  return (await cookies()).get(NAME)?.value.trim().slice(0, 100) || undefined;
}

/** Server Actions only. An empty term removes it. */
export async function storeSearchTerm(term: string): Promise<void> {
  (await cookies()).set(NAME, term, { ...OPTIONS, maxAge: term ? 30 * 60 : 0 });
}
