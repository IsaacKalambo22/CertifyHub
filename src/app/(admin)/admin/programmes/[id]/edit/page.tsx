import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { isCodeLocked, isEditable } from "@/modules/programmes";
import { updateProgrammeAction } from "@/modules/programmes/actions/programmes";
import { getProgramme, programmeDeps } from "@/modules/programmes/server";
import { ProgrammeForm } from "../../programme-form";
import { formValues } from "../../programme-text";

export const metadata: Metadata = { title: "Edit programme" };

type Params = Promise<{ id: string }>;

export default function EditProgrammePage({ params }: { params: Params }) {
  return (
    <div className="max-w-3xl space-y-6">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <EditProgramme params={params} />
      </Suspense>
    </div>
  );
}

async function EditProgramme({ params }: { params: Params }) {
  const actor = await requirePermissionForPage("programmes.update");
  const { id } = await params;
  await connection();
  const view = await getProgramme(programmeDeps, { userId: actor.userId, organisationId: actor.organisationId }, id);
  if (!view) notFound();
  const { programme: p } = view;
  const href = `/admin/programmes/${p.id}`;
  if (!isEditable(p.status)) redirect(href);

  return (
    <>
      <Link href={href} className="text-sm text-primary underline-offset-4 hover:underline">← {p.code}</Link>
      <Card>
        <CardHeader>
          <CardTitle><h1>Edit programme {p.code}</h1></CardTitle>
          <CardDescription>Old and new values are kept in the audit log.</CardDescription>
        </CardHeader>
        <CardContent>
          <ProgrammeForm
            action={updateProgrammeAction}
            initial={formValues(p)}
            hidden={{ id: p.id, expectedUpdatedAt: p.updatedAt.toISOString() }}
            published={isCodeLocked(p.status)}
            submitLabel="Save changes"
            cancelHref={href}
          />
        </CardContent>
      </Card>
    </>
  );
}
