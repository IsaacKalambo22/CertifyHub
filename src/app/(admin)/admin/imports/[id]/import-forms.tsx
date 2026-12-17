"use client";

import { useActionState, useId } from "react";
import { Loader2 } from "lucide-react";
import { errorId, FormField } from "@/components/forms/form-field";
import { NativeSelect } from "@/components/forms/native-select";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { AdminActionState } from "@/lib/auth/actions/guarded";
import { markReadyAction, runImportAction, saveMappingAction, setRowActionsAction, type ReadyState } from "@/modules/imports/actions/imports";

const Messages = ({ state }: { state: AdminActionState }) => (
  <>
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    {state.ok && <p role="status" className="text-sm text-muted-foreground">{state.ok}</p>}
  </>
);

export type MappingColumn = { index: number; header: string; field: string | null; samples: string[] };
export type FieldOption = { key: string; label: string; hint: string; required: boolean };

/** One select per column. A field can be chosen once; "Ignore" leaves the column out. */
export function MappingForm({ id, columns, fields, submitLabel }: { id: string; columns: MappingColumn[]; fields: FieldOption[]; submitLabel: string }) {
  const [state, formAction, pending] = useActionState<AdminActionState, FormData>(saveMappingAction, {});
  const uid = useId();
  return (
    <form action={formAction} className="grid gap-4">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="columns" value={columns.length} />
      {fields.map((f) => (
        <input key={f.key} type="hidden" name="label" value={`${f.key}=${f.label}`} />
      ))}
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <caption className="sr-only">Columns of the file and the field each one fills</caption>
          <thead className="bg-muted/50 text-left">
            <tr>
              <th scope="col" className="px-4 py-2 font-medium">Column in the file</th>
              <th scope="col" className="px-4 py-2 font-medium">First values</th>
              <th scope="col" className="px-4 py-2 font-medium">Field</th>
            </tr>
          </thead>
          <tbody>
            {columns.map((c) => (
              <tr key={c.index} className="border-t align-top">
                <th scope="row" className="px-4 py-2 text-left font-medium wrap-anywhere">{c.header}</th>
                <td className="px-4 py-2 text-muted-foreground">
                  {c.samples.length === 0 ? "—" : c.samples.map((v, i) => <div key={i} className="max-w-56 truncate">{v || "—"}</div>)}
                </td>
                <td className="px-4 py-2">
                  <label htmlFor={`${uid}-${c.index}`} className="sr-only">Field for column {c.header}</label>
                  <NativeSelect id={`${uid}-${c.index}`} name={`column:${c.index}`} defaultValue={c.field ?? ""} className="min-w-48">
                    <option value="">Ignore this column</option>
                    {fields.map((f) => (
                      <option key={f.key} value={f.key}>{f.label}{f.required ? " (required)" : ""}</option>
                    ))}
                  </NativeSelect>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {submitLabel}
        </Button>
        <Messages state={state} />
      </div>
    </form>
  );
}

/** The decisions are selects in the rows table, tied to this form by its id. */
export function DecisionsForm({ id, formId }: { id: string; formId: string }) {
  const [state, formAction, pending] = useActionState<AdminActionState, FormData>(setRowActionsAction, {});
  return (
    <form id={formId} action={formAction} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Save decisions on this page
      </Button>
      <Messages state={state} />
    </form>
  );
}

/** Ends the review. A reason is asked for when rows that resemble existing participants are to be created. */
export function ReadyForm({ id, needsReason, defaultReason }: { id: string; needsReason: boolean; defaultReason: string }) {
  const [state, formAction, pending] = useActionState<ReadyState, FormData>(markReadyAction, {});
  const uid = useId();
  const field = `${uid}-reason`;
  return (
    <form action={formAction} className="grid gap-3" noValidate>
      <input type="hidden" name="id" value={id} />
      {needsReason && (
        <FormField
          id={field}
          label="Why the resembling rows are different people"
          errors={state.reasonError ? [state.reasonError] : undefined}
          hint="Recorded with each participant created despite the warning."
        >
          <Textarea
            id={field}
            name="duplicateReason"
            rows={2}
            maxLength={500}
            defaultValue={state.reason ?? defaultReason}
            aria-invalid={state.reasonError ? true : undefined}
            aria-describedby={state.reasonError ? errorId(field) : `${field}-hint`}
          />
        </FormField>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Finish review
        </Button>
        <Messages state={state} />
      </div>
    </form>
  );
}

/** Runs the import. The key makes a second submit of the same form a replay, not a second run. */
export function RunForm({ id, idempotencyKey, label }: { id: string; idempotencyKey: string; label: string }) {
  const [state, formAction, pending] = useActionState<AdminActionState, FormData>(runImportAction, {});
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        {pending ? "Importing…" : label}
      </Button>
      <Messages state={state} />
    </form>
  );
}

export function DecisionSelect({ formId, rowId, label, options, value }: { formId: string; rowId: string; label: string; options: Array<{ value: string; label: string }>; value: string }) {
  const uid = useId();
  return (
    <>
      <label htmlFor={uid} className="sr-only">{label}</label>
      <NativeSelect id={uid} form={formId} name={`action:${rowId}`} defaultValue={value} className="h-9 min-w-48">
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </NativeSelect>
    </>
  );
}
