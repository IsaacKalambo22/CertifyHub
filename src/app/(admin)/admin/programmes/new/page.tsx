import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { createProgrammeAction } from "@/modules/programmes/actions/programmes";
import { ProgrammeForm } from "../programme-form";

export const metadata: Metadata = { title: "Add programme" };

export default function NewProgrammePage() {
  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/admin/programmes" className="text-sm text-primary underline-offset-4 hover:underline">← Programmes</Link>
      <Card>
        <CardHeader>
          <CardTitle><h1>Add programme</h1></CardTitle>
          <CardDescription>It starts as a draft that only staff see. Publish it when the details and grading are complete.</CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-muted" />}>
            <NewProgramme />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}

async function NewProgramme() {
  await requirePermissionForPage("programmes.create");
  return <ProgrammeForm action={createProgrammeAction} submitLabel="Create draft" cancelHref="/admin/programmes" />;
}
