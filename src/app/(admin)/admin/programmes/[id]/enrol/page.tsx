import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { importTypesFor } from "@/modules/imports";
import { notFound } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { acceptsEnrolments, MAX_BULK_ENROLMENT } from "@/modules/enrolments";
import { enrolmentDeps, getProgrammeEnrolmentSummary } from "@/modules/enrolments/server";
import { getProgramme, programmeDeps } from "@/modules/programmes/server";
import { EnrolPicker } from "./enrol-picker";

export const metadata: Metadata = { title: "Enrol participants" };

type Params = Promise<{ id: string }>;

export default function EnrolPage({ params }: { params: Params }) {
  return (
    <div className="max-w-3xl space-y-6">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <Enrol params={params} />
      </Suspense>
    </div>
  );
}

async function Enrol({ params }: { params: Params }) {
  const actor = await requirePermissionForPage("enrolments.manage");
  const { id } = await params;
  const ref = { userId: actor.userId, organisationId: actor.organisationId };
  const [view, summary] = await Promise.all([getProgramme(programmeDeps, ref, id), getProgrammeEnrolmentSummary(enrolmentDeps, ref, id)]);
  if (!view || !summary) notFound();
  const { programme: p } = view;
  const left = summary.capacity === null ? null : Math.max(0, summary.capacity - summary.active);

  return (
    <>
      <Link href={`/admin/programmes/${p.id}`} className="text-sm text-primary underline-offset-4 hover:underline">← {p.code}</Link>
      <Card>
        <CardHeader>
          <CardTitle><h1 className="wrap-anywhere">Enrol participants in {p.title}</h1></CardTitle>
          <CardDescription>
            Find active participants, tick the ones to enrol (up to {MAX_BULK_ENROLMENT} at a time), then enrol them together.{" "}
            {left === null ? "There is no limit on places." : `${left} place${left === 1 ? "" : "s"} left.`}
            {acceptsEnrolments(p.status) && importTypesFor(actor.permissions).includes("ENROLMENTS") && (
              <>
                {" "}Many people?{" "}
                <Link href={`/admin/imports/new?type=enrolments&programme=${p.id}`} className="text-primary underline-offset-4 hover:underline">
                  Import from a file
                </Link>
                .
              </>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* Stays mounted when the last place is taken, so the result of that enrolment stays on screen. */}
          {acceptsEnrolments(p.status) ? (
            <EnrolPicker programmeId={p.id} placesLeft={left} />
          ) : (
            <p className="text-sm text-muted-foreground">This programme doesn’t take enrolments now. Only published and in-progress programmes do.</p>
          )}
        </CardContent>
      </Card>
    </>
  );
}
