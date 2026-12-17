import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { formatDate, formatDateTime, StatusBadge } from "@/components/admin/display";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { changeEnrolmentStatusAction } from "@/modules/enrolments/actions/enrolments";
import { enrolmentDeps, getEnrolment } from "@/modules/enrolments/server";
import { ACTION_HELP, ACTION_LABELS, SOURCE_LABELS, STATUS_LABELS } from "../enrolment-text";
import { ReasonForm } from "./reason-form";

/** Neither the participant's name nor the programme is in the title: titles end up in browser history. */
export const metadata: Metadata = { title: "Enrolment" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const NOTICES: Record<string, string> = {
  enrolled: "The enrolment is confirmed.",
  in_progress: "The enrolment is in progress.",
  completed: "The enrolment is completed.",
  withdrawn: "The withdrawal is recorded.",
  cancelled: "The enrolment is cancelled.",
};

export default function EnrolmentPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <div className="max-w-3xl space-y-6">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <EnrolmentDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function EnrolmentDetail({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const actor = await requirePermissionForPage("enrolments.read");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const notice = typeof sp.notice === "string" && Object.hasOwn(NOTICES, sp.notice) ? NOTICES[sp.notice] : null;
  const view = await getEnrolment(enrolmentDeps, { userId: actor.userId, organisationId: actor.organisationId }, id);
  if (!view) notFound();
  const { enrolment: e, participant, programme, history, actions } = view;
  const name = [participant.firstName, participant.middleName, participant.lastName].filter(Boolean).join(" ");
  const simple = actions.filter((a) => a === "confirm" || a === "start" || a === "complete");

  return (
    <>
      <Link href={`/admin/programmes/${programme.id}/enrolments`} className="text-sm text-primary underline-offset-4 hover:underline">
        ← Enrolments in {programme.code}
      </Link>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Enrolment {e.enrolmentNumber}</h1>
          <StatusBadge status={e.status} />
        </div>
      </div>

      {notice && (
        <Alert role="status">
          <CheckCircle2 aria-hidden />
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Participant</dt>
              <dd className="font-medium wrap-anywhere">
                <Link href={`/admin/participants/${participant.id}`} className="text-primary underline-offset-4 hover:underline">{name}</Link>{" "}
                <span className="font-normal text-muted-foreground tabular-nums">{participant.participantNumber}</span>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Programme</dt>
              <dd className="font-medium wrap-anywhere">
                <Link href={`/admin/programmes/${programme.id}`} className="text-primary underline-offset-4 hover:underline">{programme.title}</Link>{" "}
                <span className="font-mono font-normal text-muted-foreground">{programme.code}</span>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Registered</dt>
              <dd className="font-medium">{formatDate(e.registeredAt)} · {SOURCE_LABELS[e.source]}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Completed</dt>
              <dd className="font-medium">{e.completedAt ? formatDate(e.completedAt) : <span className="font-normal text-muted-foreground">Not yet</span>}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      {actions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle><h2>Change status</h2></CardTitle>
            <CardDescription>Every change is kept in the history below.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            {simple.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {simple.map((a) => (
                  <ActionForm
                    key={a}
                    action={changeEnrolmentStatusAction}
                    fields={{ id: e.id, action: a }}
                    variant="default"
                    confirm={a === "complete" ? { title: `Complete ${e.enrolmentNumber}?`, description: ACTION_HELP.complete, action: ACTION_LABELS.complete } : undefined}
                  >
                    {ACTION_LABELS[a]}
                  </ActionForm>
                ))}
              </div>
            )}
            {actions.includes("withdraw") && <ReasonForm id={e.id} action="withdraw" label={ACTION_LABELS.withdraw} hint={ACTION_HELP.withdraw} />}
            {actions.includes("cancel") && <ReasonForm id={e.id} action="cancel" label={ACTION_LABELS.cancel} hint={ACTION_HELP.cancel} />}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle><h2>History</h2></CardTitle></CardHeader>
        <CardContent>
          <ol className="divide-y text-sm">
            {history.map((h) => (
              <li key={h.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap justify-between gap-2">
                  <span>
                    <span className="font-medium">
                      {h.previousStatus ? `${STATUS_LABELS[h.previousStatus]} → ${STATUS_LABELS[h.newStatus]}` : `Created as ${STATUS_LABELS[h.newStatus].toLowerCase()}`}
                    </span>
                    <span className="text-muted-foreground"> · {h.changedBy ? h.changedBy.name || h.changedBy.email : "a removed user"}</span>
                  </span>
                  <time dateTime={h.changedAt.toISOString()} className="text-muted-foreground">{formatDateTime(h.changedAt)}</time>
                </div>
                {h.reason && <p className="text-muted-foreground wrap-anywhere">Reason: {h.reason}</p>}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </>
  );
}
