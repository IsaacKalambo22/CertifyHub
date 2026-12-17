import type { Metadata } from "next";
import { randomBytes } from "node:crypto";
import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { AlertTriangle, CheckCircle2, Download } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { formatDateTime } from "@/components/admin/display";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireActorForPage } from "@/lib/auth/dal";
import { ForbiddenError } from "@/lib/errors";
import { actionsForMatch, isCancellable, ROW_STATUSES, type RowStatus } from "@/modules/imports";
import { cancelImportAction, reopenReviewAction } from "@/modules/imports/actions/imports";
import { getImport, importDeps, listImportRows, type ImportRowView, type ImportView } from "@/modules/imports/server";
import {
  IMPORT_STATUS_LABELS,
  IMPORT_STATUS_VARIANTS,
  MATCH_TEXT,
  NOTICES,
  ROW_ACTION_LABELS,
  ROW_STATUS_LABELS,
  RULE_TEXT,
  TYPE_LABELS,
} from "../import-text";
import { DecisionSelect, DecisionsForm, MappingForm, ReadyForm, RunForm } from "./import-forms";

/** The file name isn't in the title: it may name people, and titles end up in browser history. */
export const metadata: Metadata = { title: "Import" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
type ActorRef = { userId: string; organisationId: string };

const DECISIONS_FORM = "import-decisions";

export default function ImportPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <div className="max-w-5xl space-y-6">
      <Link href="/admin/imports" className="text-sm text-primary underline-offset-4 hover:underline">← Imports</Link>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <ImportDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function load(actor: ActorRef, id: string) {
  try {
    return await getImport(importDeps, actor, id);
  } catch (error) {
    if (error instanceof ForbiddenError) redirect("/forbidden");
    throw error;
  }
}

async function ImportDetail({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  await connection(); // per request: the confirming forms carry fresh keys
  const actor = await requireActorForPage();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ref = { userId: actor.userId, organisationId: actor.organisationId };
  const view = await load(ref, id);
  if (!view) notFound();
  const { batch } = view;
  const notice = typeof sp.notice === "string" && Object.hasOwn(NOTICES, sp.notice) ? NOTICES[sp.notice] : null;
  const rowFilter = typeof sp.rows === "string" && (ROW_STATUSES as readonly string[]).includes(sp.rows.toUpperCase()) ? (sp.rows.toUpperCase() as RowStatus) : null;
  const page = typeof sp.page === "string" && /^[0-9]{1,6}$/.test(sp.page) ? Number(sp.page) : 1;

  return (
    <>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">{batch.fileName}</h1>
          <Badge variant={IMPORT_STATUS_VARIANTS[batch.status]}>{IMPORT_STATUS_LABELS[batch.status]}</Badge>
        </div>
        <p className="text-muted-foreground">
          {TYPE_LABELS[batch.type]} import
          {view.programme && (
            <>
              {" into "}
              <Link href={`/admin/programmes/${view.programme.id}`} className="text-primary underline-offset-4 hover:underline">{view.programme.code}</Link>
            </>
          )}
          {" · "}
          {batch.rowCount} row{batch.rowCount === 1 ? "" : "s"} · {batch.format} · uploaded {formatDateTime(batch.createdAt)} by{" "}
          {batch.uploadedBy?.name ?? batch.uploadedBy?.email ?? "a removed user"}
        </p>
      </div>

      {notice && (
        <Alert>
          <CheckCircle2 aria-hidden />
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {view.sameFile.length > 0 && !["COMPLETED", "COMPLETED_WITH_ERRORS", "FAILED", "CANCELLED"].includes(batch.status) && (
        <Alert>
          <AlertTriangle aria-hidden />
          <AlertDescription>
            This file was uploaded before, on {formatDateTime(view.sameFile[0].createdAt)} (
            <Link href={`/admin/imports/${view.sameFile[0].id}`} className="underline underline-offset-4">see that import</Link>
            ). Check it isn&apos;t being imported twice.
          </AlertDescription>
        </Alert>
      )}
      {batch.dataPurgedAt && (
        <Alert>
          <AlertDescription>The uploaded rows were deleted on {formatDateTime(batch.dataPurgedAt)}, as for every import after its retention period. Statuses and problems are kept.</AlertDescription>
        </Alert>
      )}

      <StatusSection view={view} />

      {batch.status !== "UPLOADED" && <Rows view={view} actor={ref} filter={rowFilter} page={page} />}
    </>
  );
}

function StatusSection({ view }: { view: ImportView }) {
  const { batch, counts, duplicates } = view;
  const id = batch.id;
  const cancel = isCancellable(batch.status) && (
    <ActionForm
      action={cancelImportAction}
      fields={{ id }}
      variant="ghost"
      confirm={{ title: "Cancel this import?", description: "Nothing from this file will be imported. The checked rows stay visible until they expire.", action: "Cancel import", destructive: true }}
    >
      Cancel import
    </ActionForm>
  );

  switch (batch.status) {
    case "UPLOADED":
      return (
        <Card>
          <CardHeader>
            <CardTitle><h2>1. Choose the columns</h2></CardTitle>
            <CardDescription>Columns were matched by their names; check them. Nothing is saved yet.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Mapping view={view} submitLabel="Check rows" />
            {cancel}
          </CardContent>
        </Card>
      );
    case "AWAITING_REVIEW": {
      const importable = counts.VALID + duplicates.update + duplicates.create;
      return (
        <Card>
          <CardHeader>
            <CardTitle><h2>2. Review the rows</h2></CardTitle>
            <CardDescription>
              {counts.VALID} ready
              {duplicates.EMAIL + duplicates.POSSIBLE + duplicates.ENROLLED > 0 && `, ${counts.DUPLICATE} duplicate${counts.DUPLICATE === 1 ? "" : "s"} to decide on`}
              {counts.INVALID + counts.UNMATCHED > 0 && `, ${counts.INVALID + counts.UNMATCHED} with problems (they won't be imported)`}. Duplicates are skipped unless you choose otherwise below.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <ReadyForm id={id} needsReason={duplicates.POSSIBLE > 0} defaultReason={batch.options.duplicateReason ?? ""} />
            <p className="text-sm text-muted-foreground">
              {importable} row{importable === 1 ? "" : "s"} would be imported. After the review you can still go back before running it.
            </p>
            <details className="rounded-lg border p-4">
              <summary className="cursor-pointer text-sm font-medium">Change the columns</summary>
              <div className="mt-4">
                <Mapping view={view} submitLabel="Check rows again" />
                <p className="mt-2 text-sm text-muted-foreground">Checking again resets the decisions on duplicates.</p>
              </div>
            </details>
            {cancel}
          </CardContent>
        </Card>
      );
    }
    case "READY":
      return (
        <Card>
          <CardHeader>
            <CardTitle><h2>3. Run the import</h2></CardTitle>
            <CardDescription>
              {batch.type === "PARTICIPANTS"
                ? `${counts.VALID + duplicates.create} new participant${counts.VALID + duplicates.create === 1 ? "" : "s"}, ${duplicates.update} update${duplicates.update === 1 ? "" : "s"} to existing participants.`
                : `${counts.VALID} enrolment${counts.VALID === 1 ? "" : "s"} into ${view.programme?.code ?? "the programme"}.`}{" "}
              Every row is checked again as it is saved; a row that no longer fits is reported, not forced in.
              {batch.type === "PARTICIPANTS" && " No login accounts are created and no emails are sent."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-start gap-3">
            <RunForm id={id} idempotencyKey={randomBytes(18).toString("base64url")} label="Run import" />
            <ActionForm action={reopenReviewAction} fields={{ id }}>Back to review</ActionForm>
            {cancel}
          </CardContent>
        </Card>
      );
    case "PROCESSING":
      return (
        <Card>
          <CardHeader>
            <CardTitle><h2>Running</h2></CardTitle>
            <CardDescription>
              {view.stalled
                ? "This import stopped before it finished (the server may have restarted). Rows already saved stay saved; resuming carries on with the rest."
                : "The import is running. Reload the page in a moment."}
            </CardDescription>
          </CardHeader>
          {view.stalled && (
            <CardContent>
              <RunForm id={id} idempotencyKey={randomBytes(18).toString("base64url")} label="Resume import" />
            </CardContent>
          )}
        </Card>
      );
    case "CANCELLED":
      return null;
    default: {
      const s = batch.summary ?? { committed: counts.COMMITTED, skipped: counts.SKIPPED, failed: counts.FAILED, rejected: counts.INVALID + counts.UNMATCHED };
      return (
        <Card>
          <CardHeader>
            <CardTitle><h2>Result</h2></CardTitle>
            <CardDescription>
              Run {formatDateTime(batch.completedAt)} by {batch.confirmedBy?.name ?? batch.confirmedBy?.email ?? "a removed user"}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[
                ["Imported", s.committed],
                ["Skipped", s.skipped],
                ["Failed", s.failed],
                ["Not imported (problems)", s.rejected],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border p-3">
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      );
    }
  }
}

function Mapping({ view, submitLabel }: { view: ImportView; submitLabel: string }) {
  const requiredOneOf = view.requireOneOf ? ` At least one of ${view.requireOneOf.map((k) => view.fields.find((f) => f.key === k)?.label ?? k).join(" or ")} is needed.` : "";
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {view.fields.map((f) => `${f.label}: ${f.hint}`).join(". ")}.{requiredOneOf}
      </p>
      <MappingForm
        id={view.batch.id}
        submitLabel={submitLabel}
        fields={view.fields.map((f) => ({ key: f.key, label: f.label, hint: f.hint, required: !!f.required }))}
        columns={view.mapping.map((m) => ({ index: m.columnIndex, header: m.header, field: m.targetField, samples: view.samples.map((row) => row[m.columnIndex] ?? "") }))}
      />
    </div>
  );
}

async function Rows({ view, actor, filter, page }: { view: ImportView; actor: ActorRef; filter: RowStatus | null; page: number }) {
  const { batch, counts } = view;
  const result = await listImportRows(importDeps, actor, batch.id, { statuses: filter ? [filter] : null, page });
  if (!result) notFound();
  const labels = new Map(view.fields.map((f) => [f.key, f.label]));
  const reviewing = batch.status === "AWAITING_REVIEW";
  const base = `/admin/imports/${batch.id}`;
  const href = (rows: RowStatus | null, p = 1) => {
    const q = new URLSearchParams({ ...(rows && { rows: rows.toLowerCase() }), ...(p > 1 && { page: String(p) }) }).toString();
    return `${base}${q ? `?${q}` : ""}`;
  };
  const shown = ROW_STATUSES.filter((s) => counts[s] > 0);
  const problems = counts.INVALID + counts.UNMATCHED + counts.FAILED + counts.SKIPPED + counts.DUPLICATE;

  return (
    <section aria-labelledby="rows-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="rows-heading" className="text-lg font-semibold">Rows</h2>
        {problems > 0 && (
          <Button asChild variant="outline" size="sm">
            <a href={`${base}/problems`} download>
              <Download aria-hidden />
              Download rows with problems (CSV)
            </a>
          </Button>
        )}
      </div>
      <nav aria-label="Filter rows by status" className="flex flex-wrap gap-2 text-sm">
        {[null, ...shown].map((s) => (
          <Link
            key={s ?? "all"}
            href={href(s)}
            aria-current={s === filter ? "page" : undefined}
            className="rounded-full border px-3 py-1 aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
          >
            {s ? ROW_STATUS_LABELS[s] : "All"} <span className="tabular-nums opacity-70">{s ? counts[s] : batch.rowCount}</span>
          </Link>
        ))}
      </nav>

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <caption className="sr-only">Rows of the file{filter ? `: ${ROW_STATUS_LABELS[filter]}` : ""}</caption>
          <thead className="bg-muted/50 text-left">
            <tr>
              {["Row", "Status", "Values", reviewing ? "Problems and decisions" : "Problems"].map((h) => (
                <th key={h} scope="col" className="px-4 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">No rows here.</td>
              </tr>
            )}
            {result.rows.map((row) => (
              <tr key={row.id} className="border-t align-top">
                <td className="px-4 py-2 tabular-nums">{row.rowNumber}</td>
                <td className="px-4 py-2 whitespace-nowrap">
                  {row.status ? ROW_STATUS_LABELS[row.status] : "—"}
                  {row.targetEntityId && row.status === "COMMITTED" && (
                    <div>
                      <Link
                        href={batch.type === "PARTICIPANTS" ? `/admin/participants/${row.targetEntityId}` : `/admin/enrolments/${row.targetEntityId}`}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        View<span className="sr-only"> the record from row {row.rowNumber}</span>
                      </Link>
                    </div>
                  )}
                </td>
                <td className="px-4 py-2">
                  <RowValues row={row} labels={labels} />
                </td>
                <td className="px-4 py-2">
                  <RowProblems row={row} labels={labels} reviewing={reviewing} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        {reviewing && result.rows.some((r) => r.status === "DUPLICATE") ? <DecisionsForm id={batch.id} formId={DECISIONS_FORM} /> : <span />}
        <nav aria-label="Pagination" className="flex flex-wrap items-center gap-3">
          <span className="text-muted-foreground">page {result.page} of {result.pageCount}</span>
          {result.page > 1 && <Button asChild variant="outline" size="sm"><Link href={href(filter, result.page - 1)}>Previous</Link></Button>}
          {result.page < result.pageCount && <Button asChild variant="outline" size="sm"><Link href={href(filter, result.page + 1)}>Next</Link></Button>}
        </nav>
      </div>
    </section>
  );
}

function RowValues({ row, labels }: { row: ImportRowView; labels: Map<string, string> }) {
  if (!row.values) return <span className="text-muted-foreground">Deleted</span>;
  const entries = Object.entries(row.values);
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
      {entries.map(([field, value]) => (
        <div key={field} className="contents">
          <dt className="text-muted-foreground">{labels.get(field) ?? field}</dt>
          <dd className="wrap-anywhere">{value}</dd>
        </div>
      ))}
      {row.hidden.length > 0 && (
        <div className="contents">
          <dt className="text-muted-foreground">Hidden</dt>
          <dd>{row.hidden.map((f) => labels.get(f) ?? f).join(", ")} (personal details)</dd>
        </div>
      )}
      {entries.length === 0 && row.hidden.length === 0 && <dd className="text-muted-foreground">No mapped values</dd>}
    </dl>
  );
}

function RowProblems({ row, labels, reviewing }: { row: ImportRowView; labels: Map<string, string>; reviewing: boolean }) {
  const kind = row.matches?.kind;
  return (
    <div className="space-y-2">
      {row.errors.length > 0 && (
        <ul className="space-y-0.5">
          {row.errors.map((e, i) => (
            <li key={i}>{e.field ? `${labels.get(e.field) ?? e.field}: ` : ""}{e.message}</li>
          ))}
        </ul>
      )}
      {row.matches && kind && (
        <p>
          {MATCH_TEXT[kind]}{" "}
          {row.matches.participants.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ", "}
              <Link href={`/admin/participants/${p.id}`} className="text-primary tabular-nums underline-offset-4 hover:underline">{p.participantNumber}</Link>
              {p.rules.length > 0 && kind === "POSSIBLE" && <span className="text-muted-foreground"> ({p.rules.map((r) => RULE_TEXT[r] ?? r).join(", ")})</span>}
            </span>
          ))}
        </p>
      )}
      {reviewing && row.status === "DUPLICATE" && kind && (
        <DecisionSelect
          formId={DECISIONS_FORM}
          rowId={row.id}
          label={`Decision for row ${row.rowNumber}`}
          value={row.action ?? "SKIP"}
          options={actionsForMatch(kind).map((a) => ({ value: a, label: ROW_ACTION_LABELS[kind][a] ?? a }))}
        />
      )}
      {!reviewing && row.status === "DUPLICATE" && row.action && <p className="text-muted-foreground">{ROW_ACTION_LABELS[kind ?? "EMAIL"][row.action]}</p>}
      {row.errors.length === 0 && !row.matches && <span className="text-muted-foreground">—</span>}
    </div>
  );
}
