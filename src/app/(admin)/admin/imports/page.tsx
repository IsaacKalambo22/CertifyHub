import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FileUp } from "lucide-react";
import { formatDateTime } from "@/components/admin/display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireActorForPage } from "@/lib/auth/dal";
import { importTypesFor } from "@/modules/imports";
import { importDeps, listImports } from "@/modules/imports/server";
import { IMPORT_STATUS_LABELS, IMPORT_STATUS_VARIANTS, TYPE_LABELS } from "./import-text";

export const metadata: Metadata = { title: "Imports" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ImportsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="max-w-5xl space-y-6">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <ImportList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ImportList({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requireActorForPage();
  if (importTypesFor(actor.permissions).length === 0) redirect("/forbidden");
  const sp = await searchParams;
  const page = typeof sp.page === "string" && /^[0-9]{1,6}$/.test(sp.page) ? Number(sp.page) : 1;
  const result = await listImports(importDeps, { userId: actor.userId, organisationId: actor.organisationId }, { page });
  const href = (p: number) => (p > 1 ? `/admin/imports?page=${p}` : "/admin/imports");

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Imports</h1>
          <p className="text-muted-foreground">
            Add {result.types.map((t) => TYPE_LABELS[t].toLowerCase()).join(" or ")} from a CSV or Excel file. Nothing is saved until you review the rows and run the import.
          </p>
        </div>
        <Button asChild>
          <Link href="/admin/imports/new">
            <FileUp aria-hidden />
            New import
          </Link>
        </Button>
      </div>

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <caption className="sr-only">Imports, newest first</caption>
          <thead className="bg-muted/50 text-left">
            <tr>
              {["File", "Type", "Rows", "Status", "Uploaded"].map((h) => (
                <th key={h} scope="col" className="px-4 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.items.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">No imports yet.</td>
              </tr>
            )}
            {result.items.map((b) => (
              <tr key={b.id} className="border-t">
                <td className="px-4 py-2">
                  <Link href={`/admin/imports/${b.id}`} className="font-medium text-primary underline-offset-4 hover:underline wrap-anywhere">
                    {b.fileName}
                  </Link>
                </td>
                <td className="px-4 py-2 whitespace-nowrap">
                  {TYPE_LABELS[b.type]}
                  {b.programme && <div className="text-muted-foreground">{b.programme.code}</div>}
                </td>
                <td className="px-4 py-2 tabular-nums whitespace-nowrap">
                  {b.summary ? `${b.summary.committed} of ${b.rowCount} imported` : b.rowCount}
                </td>
                <td className="px-4 py-2"><Badge variant={IMPORT_STATUS_VARIANTS[b.status]}>{IMPORT_STATUS_LABELS[b.status]}</Badge></td>
                <td className="px-4 py-2 whitespace-nowrap">
                  {formatDateTime(b.createdAt)}
                  <div className="text-muted-foreground">{b.uploadedBy?.name ?? b.uploadedBy?.email ?? "A removed user"}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">
          {result.total} import{result.total === 1 ? "" : "s"} · page {result.page} of {result.pageCount}
        </span>
        <div className="flex gap-2">
          {result.page > 1 && <Button asChild variant="outline" size="sm"><Link href={href(result.page - 1)}>Previous</Link></Button>}
          {result.page < result.pageCount && <Button asChild variant="outline" size="sm"><Link href={href(result.page + 1)}>Next</Link></Button>}
        </div>
      </nav>
    </>
  );
}
