import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { countryOptions } from "@/modules/participants";
import { createParticipantAction } from "@/modules/participants/actions/participants";
import { participantDeps } from "@/modules/participants/server";
import { ParticipantForm } from "../participant-form";

export const metadata: Metadata = { title: "Add participant" };

export default function NewParticipantPage() {
  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/admin/participants" className="text-sm text-primary underline-offset-4 hover:underline">← Participants</Link>
      <Card>
        <CardHeader>
          <CardTitle><h1>Add participant</h1></CardTitle>
          <CardDescription>They get a participant number. No login account is created and no email is sent.</CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-muted" />}>
            <NewParticipant />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}

async function NewParticipant() {
  await requirePermissionForPage("participants.create");
  await connection();
  return (
    <ParticipantForm
      action={createParticipantAction}
      countries={countryOptions()}
      today={participantDeps.now().toISOString().slice(0, 10)}
      submitLabel="Add participant"
      cancelHref="/admin/participants"
    />
  );
}
