import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { countryOptions, PARTICIPANT_FIELDS, type ParticipantField } from "@/modules/participants";
import { updateParticipantAction } from "@/modules/participants/actions/participants";
import { getParticipant, participantDeps } from "@/modules/participants/server";
import { ParticipantForm } from "../../participant-form";

export const metadata: Metadata = { title: "Edit participant" };

type Params = Promise<{ id: string }>;

export default function EditParticipantPage({ params }: { params: Params }) {
  return (
    <div className="max-w-3xl space-y-6">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <EditParticipant params={params} />
      </Suspense>
    </div>
  );
}

async function EditParticipant({ params }: { params: Params }) {
  const actor = await requirePermissionForPage("participants.update");
  const { id } = await params;
  await connection();
  const view = await getParticipant(participantDeps, { userId: actor.userId, organisationId: actor.organisationId }, id);
  if (!view?.personal) notFound();
  const { participant, personal } = view;
  const href = `/admin/participants/${participant.id}`;
  if (participant.status === "ARCHIVED") redirect(href);
  const current = { ...participant, ...personal };

  return (
    <>
      <Link href={href} className="text-sm text-primary underline-offset-4 hover:underline">← {participant.participantNumber}</Link>
      <Card>
        <CardHeader>
          <CardTitle><h1>Edit participant {participant.participantNumber}</h1></CardTitle>
          <CardDescription>The participant number never changes. Old and new values are kept in the audit log.</CardDescription>
        </CardHeader>
        <CardContent>
          <ParticipantForm
            action={updateParticipantAction}
            countries={countryOptions()}
            today={participantDeps.now().toISOString().slice(0, 10)}
            initial={Object.fromEntries(PARTICIPANT_FIELDS.map((f) => [f, current[f] ?? ""])) as Record<ParticipantField, string>}
            hidden={{ id: participant.id, expectedUpdatedAt: participant.updatedAt.toISOString() }}
            submitLabel="Save changes"
            cancelHref={href}
          />
        </CardContent>
      </Card>
    </>
  );
}
