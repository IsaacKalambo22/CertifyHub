import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { CheckCircle2, Plus } from "lucide-react";
import { StatusBadge } from "@/components/admin/display";
import { NativeSelect } from "@/components/forms/native-select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { parseProgrammeListParams, PROGRAMME_STATUS_FILTERS, programmeListHref } from "@/modules/programmes/actions/list-params";
import { listProgrammes, programmeDeps } from "@/modules/programmes/server";
import { dateRange, DELIVERY_LABELS } from "./programme-text";

export const metadata: Metadata = { title: "Programmes" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ProgrammesPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <h1 className="text-2xl font-semibold tracking-tight">Programmes</h1>
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </div>
      }
    >
      <ProgrammeList searchParams={searchParams} />
    </Suspense>
  );
}

async function ProgrammeList({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requirePermissionForPage("programmes.read");
  const raw = await searchParams;
  const params = parseProgrammeListParams(raw);
  const result = await listProgrammes(
    programmeDeps,
    { userId: actor.userId, organisationId: actor.organisationId },
    { query: params.q || undefined, statuses: PROGRAMME_STATUS_FILTERS[params.status].statuses, page: params.page },
  );
  const filtered = !!params.q || !!params.status;
  const pageHref = (page: number) => programmeListHref({ ...params, page });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Programmes</h1>
        {actor.permissions.has("programmes.create") && (
          <Button asChild>
            <Link href="/admin/programmes/new">
              <Plus aria-hidden />
              Add programme
            </Link>
          </Button>
        )}
      </div>

      {raw.notice === "deleted" && (
        <Alert role="status">
          <CheckCircle2 aria-hidden />
          <AlertDescription>Programme deleted.</AlertDescription>
        </Alert>
      )}

      {/* A plain GET form: codes and titles aren't personal, so the filter can live in the URL. */}
      <form key={pageHref(1)} action="/admin/programmes" className="flex flex-wrap items-end gap-3" role="search" aria-label="Filter programmes">
        <div className="grid w-full gap-1 sm:w-72">
          <label htmlFor="programmes-q" className="text-sm font-medium">Search</label>
          <Input id="programmes-q" name="q" type="search" maxLength={100} autoComplete="off" placeholder="Code or title" defaultValue={params.q} />
        </div>
        <div className="grid gap-1">
          <label htmlFor="programmes-status" className="text-sm font-medium">Status</label>
          <NativeSelect id="programmes-status" name="status" defaultValue={params.status}>
            {Object.entries(PROGRAMME_STATUS_FILTERS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
          </NativeSelect>
        </div>
        <Button type="submit" variant="outline">Apply</Button>
        {filtered && <Button asChild variant="ghost"><Link href="/admin/programmes">Clear</Link></Button>}
      </form>

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <caption className="sr-only">Programmes in your organisation</caption>
          <thead className="bg-muted/50 text-left">
            <tr>
              {["Code", "Title", "Dates", "Delivery", "Status"].map((h) => (
                <th key={h} scope="col" className="px-4 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.items.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  {filtered ? "No programmes match these filters." : "No programmes yet."}
                </td>
              </tr>
            )}
            {result.items.map((p) => (
              <tr key={p.id} className="border-t">
                <td className="px-4 py-2 font-mono whitespace-nowrap">{p.code}</td>
                <td className="px-4 py-2">
                  <Link href={`/admin/programmes/${p.id}`} className="font-medium text-primary underline-offset-4 hover:underline wrap-anywhere">{p.title}</Link>
                  {p.provider && <div className="text-muted-foreground wrap-anywhere">{p.provider}</div>}
                </td>
                <td className="px-4 py-2 whitespace-nowrap">{dateRange(p.startDate, p.endDate)}</td>
                <td className="px-4 py-2 whitespace-nowrap">{DELIVERY_LABELS[p.deliveryMode]}</td>
                <td className="px-4 py-2">
                  <div className="flex flex-wrap gap-1.5">
                    <StatusBadge status={p.status} />
                    {p.status === "PUBLISHED" && p.startDate && p.startDate <= result.today && <Badge variant="outline">Due to start</Badge>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">
          {result.total} programme{result.total === 1 ? "" : "s"} · page {result.page} of {result.pageCount}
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
