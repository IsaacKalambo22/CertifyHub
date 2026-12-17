import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Pencil } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { formatDate, formatDateTime, StatusBadge } from "@/components/admin/display";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { countryName, type Gender, type ParticipantField, type ParticipantStatus } from "@/modules/participants";
import { setParticipantStatusAction } from "@/modules/participants/actions/participants";
import { getParticipant, getParticipantHistory, participantDeps, type ParticipantHistoryEntry } from "@/modules/participants/server";
import { enrolmentDeps, listParticipantEnrolments } from "@/modules/enrolments/server";
import { FIELD_LABELS, GENDER_LABELS, participantName } from "../participant-text";

/** The name is left out on purpose: titles end up in browser history. */
export const metadata: Metadata = { title: "Participant" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
type Ref = { userId: string; organisationId: string };

const NOTICES: Record<string, string> = {
  created: "Participant added.",
  updated: "Changes saved.",
  unchanged: "Nothing was changed.",
};

export default function ParticipantPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <div className="max-w-4xl space-y-6">
      <Link href="/admin/participants" className="text-sm text-primary underline-offset-4 hover:underline">← Participants</Link>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <ParticipantDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ParticipantDetail({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const actor = await requirePermissionForPage("participants.read");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ref: Ref = { userId: actor.userId, organisationId: actor.organisationId };
  const view = await getParticipant(participantDeps, ref, id);
  if (!view) notFound();
  const { participant: p, personal, canUpdate } = view;
  const notice = typeof sp.notice === "string" && Object.hasOwn(NOTICES, sp.notice) ? NOTICES[sp.notice] : null;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">{participantName(p)}</h1>
            <StatusBadge status={p.status} />
          </div>
          <p className="text-muted-foreground">{p.participantNumber} · added {formatDate(p.createdAt)}</p>
        </div>
        {canUpdate && p.status !== "ARCHIVED" && (
          <Button asChild variant="outline">
            <Link href={`/admin/participants/${p.id}/edit`}>
              <Pencil aria-hidden />
              Edit
            </Link>
          </Button>
        )}
      </div>

      {notice && (
        <Alert role="status">
          <CheckCircle2 aria-hidden />
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader><CardTitle><h2>Contact</h2></CardTitle></CardHeader>
        <CardContent>
          <Details rows={[["Email", p.email], ["Phone", p.phone]]} />
        </CardContent>
      </Card>

      {personal && (
        <Card>
          <CardHeader>
            <CardTitle><h2>Personal details</h2></CardTitle>
            <CardDescription>Only staff who can edit participants see these.</CardDescription>
          </CardHeader>
          <CardContent>
            <Details
              rows={[
                ["Date of birth", personal.dateOfBirth && formatDate(new Date(personal.dateOfBirth))],
                ["Gender", personal.gender && GENDER_LABELS[personal.gender]],
                ["Nationality", personal.nationality && countryName(personal.nationality)],
                ["Address", personal.address],
              ]}
            />
          </CardContent>
        </Card>
      )}

      {actor.permissions.has("enrolments.read") && actor.permissions.has("programmes.read") && (
        <Suspense fallback={<div className="h-32 animate-pulse rounded-xl bg-muted" />}>
          <Programmes actor={ref} id={p.id} />
        </Suspense>
      )}

      {canUpdate && (
        <Card>
          <CardHeader>
            <CardTitle><h2>Status</h2></CardTitle>
            <CardDescription>{STATUS_HELP[p.status]}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <StatusActions id={p.id} status={p.status} number={p.participantNumber} />
          </CardContent>
        </Card>
      )}

      {actor.permissions.has("audit.read") && (
        <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-muted" />}>
          <History actor={ref} id={p.id} />
        </Suspense>
      )}
    </>
  );
}

async function Programmes({ actor, id }: { actor: Ref; id: string }) {
  const enrolments = (await listParticipantEnrolments(enrolmentDeps, actor, id)) ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Programmes</h2></CardTitle>
        <CardDescription>Every enrolment, newest first, including withdrawn and cancelled ones.</CardDescription>
      </CardHeader>
      <CardContent>
        {enrolments.length === 0 ? (
          <p className="text-sm text-muted-foreground">Not enrolled in any programme. Enrol participants from a programme’s page.</p>
        ) : (
          <ul className="divide-y text-sm">
            {enrolments.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <span className="wrap-anywhere">
                  <Link href={`/admin/programmes/${e.programme.id}`} className="font-medium text-primary underline-offset-4 hover:underline">{e.programme.title}</Link>{" "}
                  <span className="font-mono text-muted-foreground">{e.programme.code}</span>
                  <span className="block text-muted-foreground">
                    <Link href={`/admin/enrolments/${e.id}`} className="underline-offset-4 hover:underline">{e.enrolmentNumber}</Link> · registered {formatDate(e.registeredAt)}
                  </span>
                </span>
                <StatusBadge status={e.status} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function Details({ rows }: { rows: Array<[label: string, value: ReactNode]> }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium whitespace-pre-line wrap-anywhere">{value || <span className="font-normal text-muted-foreground">Not recorded</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

const STATUS_HELP: Record<ParticipantStatus, string> = {
  ACTIVE: "Deactivate someone who is not taking part for now. Archive a record that is no longer needed day to day.",
  INACTIVE: "This participant is not taking part for now.",
  ARCHIVED: "Archived records can’t be edited and are hidden from the directory. The number, email and history are kept.",
};

function StatusActions({ id, status, number }: { id: string; status: ParticipantStatus; number: string }) {
  const button = (to: ParticipantStatus, label: string, confirm?: { title: string; description: string; action: string }) => (
    <ActionForm key={to} action={setParticipantStatusAction} fields={{ id, status: to }} confirm={confirm} variant={to === "ARCHIVED" ? "ghost" : "outline"}>
      {label}
    </ActionForm>
  );
  const archive = button("ARCHIVED", "Archive", {
    title: `Archive ${number}?`,
    description: "The record is hidden from the directory and can’t be edited. Nothing is deleted, the number stays reserved, and you can restore it later.",
    action: "Archive participant",
  });
  if (status === "ARCHIVED") return button("ACTIVE", "Restore");
  return (
    <>
      {status === "ACTIVE" ? button("INACTIVE", "Deactivate") : button("ACTIVE", "Activate")}
      {archive}
    </>
  );
}

async function History({ actor, id }: { actor: Ref; id: string }) {
  const entries = await getParticipantHistory(participantDeps, actor, id);
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>History</h2></CardTitle>
        <CardDescription>The latest 50 changes to this participant.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="divide-y text-sm">
          {entries.map((e) => (
            <li key={e.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap justify-between gap-2">
                <span><span className="font-medium">{describe(e)}</span><span className="text-muted-foreground"> · {e.actorName}</span></span>
                <time dateTime={e.at.toISOString()} className="text-muted-foreground">{formatDateTime(e.at)}</time>
              </div>
              {e.reason && <p className="text-muted-foreground wrap-anywhere">Reason: {e.reason}</p>}
              {e.changes.length > 0 && (
                <ul className="space-y-0.5 text-muted-foreground">
                  {e.changes.map((c) => (
                    <li key={c.field} className="wrap-anywhere">
                      {FIELD_LABELS[c.field as ParticipantField]}: {c.hidden ? "changed" : <>{display(c.field, c.before)} → <span className="text-foreground">{display(c.field, c.after)}</span></>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

const STATUS_DONE: Record<string, string> = { ACTIVE: "Activated", INACTIVE: "Deactivated", ARCHIVED: "Archived" };

function describe(e: ParticipantHistoryEntry): string {
  switch (e.action) {
    case "participant.created":
      return "Added";
    case "participant.updated":
      return "Edited";
    case "participant.status_changed":
      return e.metadata.from === "ARCHIVED" ? "Restored" : STATUS_DONE[String(e.metadata.to)];
    case "participant.duplicate_overridden":
      return "Saved despite a possible duplicate";
    default:
      return e.action;
  }
}

function display(field: string, value: string | null): string {
  if (value === null) return "empty";
  if (field === "gender") return GENDER_LABELS[value as Gender] ?? value;
  if (field === "nationality") return countryName(value);
  if (field === "dateOfBirth") return formatDate(new Date(value));
  return value;
}
