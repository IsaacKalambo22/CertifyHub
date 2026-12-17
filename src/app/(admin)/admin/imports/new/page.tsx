import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActorForPage } from "@/lib/auth/dal";
import { importTypesFor, MAX_FILE_BYTES, MAX_ROWS, STAGED_DATA_DAYS, type ImportType } from "@/modules/imports";
import { acceptsEnrolments } from "@/modules/enrolments";
import { getProgramme, listProgrammes, programmeDeps } from "@/modules/programmes/server";
import { TYPE_PARAMS } from "../import-text";
import { UploadForm, type ProgrammeOption } from "./upload-form";

export const metadata: Metadata = { title: "New import" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function NewImportPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="max-w-2xl space-y-6">
      <Link href="/admin/imports" className="text-sm text-primary underline-offset-4 hover:underline">← Imports</Link>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <NewImport searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewImport({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requireActorForPage();
  const types = importTypesFor(actor.permissions);
  if (types.length === 0) redirect("/forbidden");
  const sp = await searchParams;
  const requested = types.find((t) => TYPE_PARAMS[t] === sp.type) ?? types[0];

  let programmes: ProgrammeOption[] = [];
  let morePrograms = false;
  if (types.includes("ENROLMENTS")) {
    const open = await listProgrammes(programmeDeps, { userId: actor.userId, organisationId: actor.organisationId }, { statuses: ["PUBLISHED", "IN_PROGRESS"] });
    programmes = open.items.map((p) => ({ id: p.id, label: `${p.code} · ${p.title}` }));
    morePrograms = open.pageCount > 1;
    // Linked from a programme's enrol page: that programme is offered even beyond the first page.
    if (typeof sp.programme === "string" && !programmes.some((p) => p.id === sp.programme)) {
      const linked = await getProgramme(programmeDeps, { userId: actor.userId, organisationId: actor.organisationId }, sp.programme);
      if (linked && acceptsEnrolments(linked.programme.status)) programmes.unshift({ id: linked.programme.id, label: `${linked.programme.code} · ${linked.programme.title}` });
    }
  }
  const programmeId = typeof sp.programme === "string" && programmes.some((p) => p.id === sp.programme) ? sp.programme : "";

  return (
    <>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">New import</h1>
        <p className="text-muted-foreground">
          Upload a .csv or .xlsx file of at most {MAX_FILE_BYTES / 1024 / 1024} MB and {MAX_ROWS.toLocaleString("en-GB")} rows. The first row must hold the column names; only the first sheet of a workbook is read.
          You choose the columns and review every row before anything is saved. The file itself isn&apos;t kept, and the uploaded rows are deleted after {STAGED_DATA_DAYS} days.
        </p>
      </div>
      <UploadForm
        types={types as ImportType[]}
        initialType={requested}
        programmes={programmes}
        initialProgrammeId={programmeId}
        moreProgrammes={morePrograms}
        maxBytes={MAX_FILE_BYTES}
      />
    </>
  );
}
