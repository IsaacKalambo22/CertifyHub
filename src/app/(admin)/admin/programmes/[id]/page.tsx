import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Pencil, TriangleAlert, UserPlus } from "lucide-react";
import { ActionForm, type Confirmation } from "@/components/admin/action-form";
import { formatDateTime, StatusBadge } from "@/components/admin/display";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionForPage } from "@/lib/auth/dal";
import {
  isDeletable,
  isEditable,
  nextAction,
  PROGRAMME_ACTIONS,
  type DeliveryMode,
  type GradingMode,
  type ProgrammeAction,
  type ProgrammeField,
} from "@/modules/programmes";
import { changeProgrammeStatusAction, deleteProgrammeAction } from "@/modules/programmes/actions/programmes";
import { getProgramme, getProgrammeHistory, programmeDeps, type Programme, type ProgrammeHistoryEntry } from "@/modules/programmes/server";
import { enrolmentDeps, getProgrammeEnrolmentSummary } from "@/modules/enrolments/server";
import { ACTION_LABELS, dateRange, DELIVERY_LABELS, FIELD_LABELS, formatDay, formatScore, GRADING_LABELS, STATUS_HELP } from "../programme-text";

export const metadata: Metadata = { title: "Programme" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
type Ref = { userId: string; organisationId: string };

const NOTICES: Record<string, string> = {
  created: "Draft created.",
  updated: "Changes saved.",
  unchanged: "Nothing was changed.",
};

export default function ProgrammePage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <div className="max-w-4xl space-y-6">
      <Link href="/admin/programmes" className="text-sm text-primary underline-offset-4 hover:underline">← Programmes</Link>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <ProgrammeDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ProgrammeDetail({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const actor = await requirePermissionForPage("programmes.read");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ref: Ref = { userId: actor.userId, organisationId: actor.organisationId };
  const view = await getProgramme(programmeDeps, ref, id);
  if (!view) notFound();
  const { programme: p, can } = view;
  const notice = typeof sp.notice === "string" && Object.hasOwn(NOTICES, sp.notice) ? NOTICES[sp.notice] : null;
  const next = nextAction(p.status);
  const mayTakeNext = next !== null && (PROGRAMME_ACTIONS[next].permission === "programmes.publish" ? can.publish : can.update);
  const mayDelete = can.update && isDeletable(p.status);
  const gradingIncomplete = p.gradingMode === "NUMERICAL" && [p.minimumScore, p.maximumScore, p.passingScore].includes(null);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">{p.title}</h1>
            <StatusBadge status={p.status} />
          </div>
          <p className="text-muted-foreground">
            <span className="font-mono">{p.code}</span> · {dateRange(p.startDate, p.endDate)}
          </p>
        </div>
        {can.update && isEditable(p.status) && (
          <Button asChild variant="outline">
            <Link href={`/admin/programmes/${p.id}/edit`}>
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
        <CardHeader><CardTitle><h2>Details</h2></CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <Details
            rows={[
              ["Provider", p.provider],
              ["Delivery", DELIVERY_LABELS[p.deliveryMode]],
              ["Location", p.location],
              ["Dates", p.startDate || p.endDate ? dateRange(p.startDate, p.endDate) : null],
              ["Registration deadline", formatDay(p.registrationDeadline)],
              ["Completed on", formatDay(p.completionDate)],
              ["Capacity", p.capacity === null ? "No limit" : `${p.capacity} participants`],
              ["Self-enrolment", p.selfEnrolmentEnabled ? "Allowed, confirmed by staff" : "Staff enrol participants"],
              ["Certificate validity", p.certificateValidityMonths === null ? "Doesn’t expire" : `${p.certificateValidityMonths} months`],
            ]}
          />
          {p.description && (
            <div className="text-sm">
              <div className="text-muted-foreground">Description</div>
              <p className="whitespace-pre-line wrap-anywhere">{p.description}</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle><h2>Grading</h2></CardTitle>
          <CardDescription>{GRADING_LABELS[p.gradingMode]}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {gradingIncomplete && (
            <Alert>
              <TriangleAlert aria-hidden />
              <AlertDescription>The grading is incomplete. Enter the minimum, maximum and passing scores before publishing.</AlertDescription>
            </Alert>
          )}
          {p.gradingMode === "NUMERICAL" ? (
            <Details
              rows={[
                ["Minimum score", formatScore(p.minimumScore, p.decimalPlaces)],
                ["Maximum score", formatScore(p.maximumScore, p.decimalPlaces)],
                ["Passing score", formatScore(p.passingScore, p.decimalPlaces)],
                ["Decimal places", String(p.decimalPlaces)],
              ]}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Each result is recorded as pass or fail.</p>
          )}
        </CardContent>
      </Card>

      {actor.permissions.has("enrolments.read") && (
        <Suspense fallback={<div className="h-32 animate-pulse rounded-xl bg-muted" />}>
          <Enrolments actor={ref} id={p.id} canManage={actor.permissions.has("enrolments.manage")} />
        </Suspense>
      )}

      {(mayTakeNext || mayDelete) && (
        <Card>
          <CardHeader>
            <CardTitle><h2>Status</h2></CardTitle>
            <CardDescription>{STATUS_HELP[p.status]}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            {next && mayTakeNext && (
              <ActionForm action={changeProgrammeStatusAction} fields={{ id: p.id, action: next }} confirm={CONFIRM[next](p)} variant="default">
                {ACTION_LABELS[next]}
              </ActionForm>
            )}
            {mayDelete && (
              <ActionForm
                action={deleteProgrammeAction}
                fields={{ id: p.id }}
                variant="ghost"
                confirm={{
                  title: `Delete ${p.code}?`,
                  description: "The programme and its grading are removed. Its history stays in the audit log. This can’t be undone.",
                  action: "Delete programme",
                  destructive: true,
                }}
              >
                Delete
              </ActionForm>
            )}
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

async function Enrolments({ actor, id, canManage }: { actor: Ref; id: string; canManage: boolean }) {
  const summary = await getProgrammeEnrolmentSummary(enrolmentDeps, actor, id);
  if (!summary) return null;
  const { counts, active, capacity, open } = summary;
  const left = capacity === null ? null : Math.max(0, capacity - active);
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Enrolments</h2></CardTitle>
        <CardDescription>
          {capacity === null ? `${active} enrolled, no limit` : `${active} of ${capacity} places taken, ${left} left`}
          {counts.REGISTERED > 0 && ` · ${counts.REGISTERED} awaiting confirmation`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        <Button asChild variant="outline">
          <Link href={`/admin/programmes/${id}/enrolments`}>View enrolments</Link>
        </Button>
        {canManage && open && (
          <Button asChild>
            <Link href={`/admin/programmes/${id}/enrol`}>
              <UserPlus aria-hidden />
              Enrol participants
            </Link>
          </Button>
        )}
        {canManage && !open && (
          <span className="text-sm text-muted-foreground">
            {left === 0 ? "The programme is full. Raise its capacity to enrol more." : "Only published and in-progress programmes take enrolments."}
          </span>
        )}
      </CardContent>
    </Card>
  );
}

const CONFIRM: Record<ProgrammeAction, (p: Programme) => Confirmation> = {
  publish: (p) => ({
    title: `Publish ${p.code}?`,
    description: "It opens for enrolment, and its code can no longer change. A published programme can’t go back to draft.",
    action: "Publish programme",
  }),
  start: (p) => ({
    title: `Start ${p.code}?`,
    description: "Mark the training as under way. Every enrolled participant starts with it. This can’t be undone.",
    action: "Start programme",
  }),
  complete: (p) => ({
    title: `Complete ${p.code}?`,
    description: "Today becomes the completion date and the programme becomes read-only. This can’t be undone.",
    action: "Complete programme",
  }),
  archive: (p) => ({ title: `Archive ${p.code}?`, description: "It is hidden from the default list and stays read-only.", action: "Archive programme" }),
};

function Details({ rows }: { rows: Array<[label: string, value: ReactNode]> }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium wrap-anywhere">{value || <span className="font-normal text-muted-foreground">Not set</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

async function History({ actor, id }: { actor: Ref; id: string }) {
  const entries = await getProgrammeHistory(programmeDeps, actor, id);
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>History</h2></CardTitle>
        <CardDescription>The latest 50 changes to this programme.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="divide-y text-sm">
          {entries.map((e) => (
            <li key={e.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap justify-between gap-2">
                <span><span className="font-medium">{describe(e)}</span><span className="text-muted-foreground"> · {e.actorName}</span></span>
                <time dateTime={e.at.toISOString()} className="text-muted-foreground">{formatDateTime(e.at)}</time>
              </div>
              {e.changes.length > 0 && (
                <ul className="space-y-0.5 text-muted-foreground">
                  {e.changes.map((c) => (
                    <li key={c.field} className="wrap-anywhere">
                      {FIELD_LABELS[c.field as ProgrammeField] ?? c.field}: {display(c.field, c.before)} → <span className="text-foreground">{display(c.field, c.after)}</span>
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

const STATUS_DONE: Record<string, string> = { PUBLISHED: "Published", IN_PROGRESS: "Started", COMPLETED: "Completed", ARCHIVED: "Archived" };

function describe(e: ProgrammeHistoryEntry): string {
  switch (e.action) {
    case "programme.created":
      return "Created as a draft";
    case "programme.updated":
      return "Edited";
    case "programme.status_changed":
      return STATUS_DONE[String(e.metadata.to)] ?? "Status changed";
    default:
      return e.action;
  }
}

function display(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "empty";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (field === "deliveryMode") return DELIVERY_LABELS[value as DeliveryMode] ?? String(value);
  if (field === "gradingMode") return GRADING_LABELS[value as GradingMode] ?? String(value);
  if (field === "startDate" || field === "endDate" || field === "registrationDeadline") return formatDay(String(value)) ?? String(value);
  if (field === "description" && String(value).length > 80) return `${String(value).slice(0, 80)}…`;
  return String(value);
}
