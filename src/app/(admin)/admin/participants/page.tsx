import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { formatDate, StatusBadge } from "@/components/admin/display";
import { NativeSelect } from "@/components/forms/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { EMAIL_FILTERS, listHref, parseListParams, STATUS_FILTERS } from "@/modules/participants/actions/list-params";
import { searchParticipantsAction } from "@/modules/participants/actions/participants";
import { readSearchTerm } from "@/modules/participants/actions/search-cookie";
import { listParticipants, participantDeps } from "@/modules/participants/server";
import { participantName } from "./participant-text";

export const metadata: Metadata = { title: "Participants" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ParticipantsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <h1 className="text-2xl font-semibold tracking-tight">Participants</h1>
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </div>
      }
    >
      <Directory searchParams={searchParams} />
    </Suspense>
  );
}

async function Directory({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requirePermissionForPage("participants.read");
  const params = parseListParams(await searchParams);
  const query = params.searching ? await readSearchTerm() : undefined;
  const result = await listParticipants(
    participantDeps,
    { userId: actor.userId, organisationId: actor.organisationId },
    {
      query,
      statuses: STATUS_FILTERS[params.status].statuses,
      hasEmail: params.email ? params.email === "with" : undefined,
      page: params.page,
    },
  );
  const filtered = !!query || !!params.status || !!params.email;
  const pageHref = (page: number) => listHref({ ...params, searching: !!query, page });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Participants</h1>
        {actor.permissions.has("participants.create") && (
          <Button asChild>
            <Link href="/admin/participants/new">
              <UserPlus aria-hidden />
              Add participant
            </Link>
          </Button>
        )}
      </div>

      {/* A new result set gets a new form, so its fields always show what is applied. */}
      <form key={pageHref(1) + (query ?? "")} action={searchParticipantsAction} className="flex flex-wrap items-end gap-3" role="search" aria-label="Filter participants">
        <div className="grid w-full gap-1 sm:w-72">
          <label htmlFor="participants-q" className="text-sm font-medium">Search</label>
          <Input id="participants-q" name="q" type="search" maxLength={100} autoComplete="off" placeholder="Name, email or number" defaultValue={query} />
        </div>
        <div className="grid gap-1">
          <label htmlFor="participants-status" className="text-sm font-medium">Status</label>
          <NativeSelect id="participants-status" name="status" defaultValue={params.status}>
            {Object.entries(STATUS_FILTERS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
          </NativeSelect>
        </div>
        <div className="grid gap-1">
          <label htmlFor="participants-email" className="text-sm font-medium">Email</label>
          <NativeSelect id="participants-email" name="email" defaultValue={params.email}>
            {Object.entries(EMAIL_FILTERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </NativeSelect>
        </div>
        <Button type="submit" variant="outline">Apply</Button>
        {filtered && <Button asChild variant="ghost"><Link href="/admin/participants">Clear</Link></Button>}
      </form>

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <caption className="sr-only">Participants in your organisation</caption>
          <thead className="bg-muted/50 text-left">
            <tr>
              {["Number", "Name", "Phone", "Status", "Added"].map((h) => (
                <th key={h} scope="col" className="px-4 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.items.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  {filtered ? "No participants match these filters." : "No participants yet."}
                </td>
              </tr>
            )}
            {result.items.map((p) => (
              <tr key={p.id} className="border-t">
                <td className="px-4 py-2 whitespace-nowrap tabular-nums">{p.participantNumber}</td>
                <td className="px-4 py-2">
                  <Link href={`/admin/participants/${p.id}`} className="font-medium text-primary underline-offset-4 hover:underline">{participantName(p)}</Link>
                  <div className="text-muted-foreground">{p.email ?? "No email"}</div>
                </td>
                <td className="px-4 py-2 whitespace-nowrap">{p.phone ?? "—"}</td>
                <td className="px-4 py-2"><StatusBadge status={p.status} /></td>
                <td className="px-4 py-2 whitespace-nowrap">{formatDate(p.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">
          {result.total} participant{result.total === 1 ? "" : "s"} · page {result.page} of {result.pageCount}
          {params.status === "" && " · archived not shown"}
        </span>
        <div className="flex gap-2">
          {result.page > 1 && <Button asChild variant="outline" size="sm"><Link href={pageHref(result.page - 1)}>Previous</Link></Button>}
          {result.page < result.pageCount && <Button asChild variant="outline" size="sm"><Link href={pageHref(result.page + 1)}>Next</Link></Button>}
        </div>
      </nav>
    </div>
  );
}
