import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { UserPlus } from "lucide-react";
import { formatDate, StatusBadge } from "@/components/admin/display";
import { Button } from "@/components/ui/button";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { ACTIVE_ENROLMENT_STATUSES, ENROLMENT_STATUSES, type EnrolmentStatus } from "@/modules/enrolments";
import { enrolmentDeps, listProgrammeEnrolments } from "@/modules/enrolments/server";
import { SOURCE_LABELS, STATUS_FILTER_LABELS } from "../../../enrolments/enrolment-text";

export const metadata: Metadata = { title: "Enrolments" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const FILTERS: Record<string, readonly EnrolmentStatus[]> = {
  "": ACTIVE_ENROLMENT_STATUSES,
  all: ENROLMENT_STATUSES,
  ...Object.fromEntries(ENROLMENT_STATUSES.map((s) => [s.toLowerCase(), [s]])),
};

export default function ProgrammeEnrolmentsPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <div className="max-w-5xl space-y-6">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <EnrolmentList params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function EnrolmentList({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const actor = await requirePermissionForPage("enrolments.read");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const filter = typeof sp.status === "string" && Object.hasOwn(FILTERS, sp.status) ? sp.status : "";
  const page = typeof sp.page === "string" && /^[0-9]{1,6}$/.test(sp.page) ? Number(sp.page) : 1;
  const result = await listProgrammeEnrolments(enrolmentDeps, { userId: actor.userId, organisationId: actor.organisationId }, id, {
    statuses: FILTERS[filter],
    page,
  });
  if (!result) notFound();
  const { programme, summary } = result;
  const base = `/admin/programmes/${programme.id}`;
  const href = (status: string, p = 1) => {
    const q = new URLSearchParams({ ...(status && { status }), ...(p > 1 && { page: String(p) }) }).toString();
    return `${base}/enrolments${q ? `?${q}` : ""}`;
  };

  return (
    <>
      <Link href={base} className="text-sm text-primary underline-offset-4 hover:underline">← {programme.code}</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">Enrolments: {programme.title}</h1>
          <p className="text-muted-foreground">
            {summary.capacity === null ? `${summary.active} enrolled, no limit` : `${summary.active} of ${summary.capacity} places taken`}
          </p>
        </div>
        {result.canManage && summary.open && (
          <Button asChild>
            <Link href={`${base}/enrol`}>
              <UserPlus aria-hidden />
              Enrol participants
            </Link>
          </Button>
        )}
      </div>

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2 text-sm">
        {Object.keys(FILTERS).map((key) => {
          const count = key === "" ? summary.active : key === "all" ? ENROLMENT_STATUSES.reduce((n, s) => n + summary.counts[s], 0) : summary.counts[key.toUpperCase() as EnrolmentStatus];
          return (
            <Link
              key={key}
              href={href(key)}
              aria-current={key === filter ? "page" : undefined}
              className="rounded-full border px-3 py-1 aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
            >
              {STATUS_FILTER_LABELS[key] ?? key} <span className="tabular-nums opacity-70">{count}</span>
            </Link>
          );
        })}
      </nav>

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <caption className="sr-only">Enrolments in {programme.code}</caption>
          <thead className="bg-muted/50 text-left">
            <tr>
              {["Enrolment", "Participant", "Status", "Source", "Registered"].map((h) => (
                <th key={h} scope="col" className="px-4 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.items.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">No enrolments here.</td>
              </tr>
            )}
            {result.items.map((e) => (
              <tr key={e.id} className="border-t">
                <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                  <Link href={`/admin/enrolments/${e.id}`} className="font-medium text-primary underline-offset-4 hover:underline">{e.enrolmentNumber}</Link>
                </td>
                <td className="px-4 py-2">
                  <Link href={`/admin/participants/${e.participant.id}`} className="underline-offset-4 hover:underline wrap-anywhere">
                    {[e.participant.firstName, e.participant.middleName, e.participant.lastName].filter(Boolean).join(" ")}
                  </Link>
                  <div className="text-muted-foreground tabular-nums">{e.participant.participantNumber}</div>
                </td>
                <td className="px-4 py-2"><StatusBadge status={e.status} /></td>
                <td className="px-4 py-2 whitespace-nowrap">{SOURCE_LABELS[e.source]}</td>
                <td className="px-4 py-2 whitespace-nowrap">{formatDate(e.registeredAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">
          {result.total} enrolment{result.total === 1 ? "" : "s"} · page {result.page} of {result.pageCount}
        </span>
        <div className="flex gap-2">
          {result.page > 1 && <Button asChild variant="outline" size="sm"><Link href={href(filter, result.page - 1)}>Previous</Link></Button>}
          {result.page < result.pageCount && <Button asChild variant="outline" size="sm"><Link href={href(filter, result.page + 1)}>Next</Link></Button>}
        </div>
      </nav>
    </>
  );
}
