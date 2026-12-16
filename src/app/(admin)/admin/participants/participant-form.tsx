"use client";

import { useActionState, useId, useLayoutEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Loader2, TriangleAlert } from "lucide-react";
import { StatusBadge } from "@/components/admin/display";
import { errorId, fieldAria, FormField } from "@/components/forms/form-field";
import { NativeSelect } from "@/components/forms/native-select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EARLIEST_DATE_OF_BIRTH, GENDERS, type ParticipantField } from "@/modules/participants";
import type { ParticipantFormState } from "@/modules/participants/actions/participants";
import { FIELD_LABELS, GENDER_LABELS, RULE_LABELS } from "./participant-text";

type Props = {
  action: (prev: ParticipantFormState, formData: FormData) => Promise<ParticipantFormState>;
  countries: Array<{ code: string; name: string }>;
  /** Today in UTC, the latest date of birth the server accepts. */
  today: string;
  initial?: Record<ParticipantField, string>;
  /** Editing: which record, and the version this form was filled from. */
  hidden?: { id: string; expectedUpdatedAt: string };
  submitLabel: string;
  cancelHref: string;
};

/**
 * Next.js keeps a page that was navigated away from, with its state. Someone
 * else's half-typed details or an old warning must not be there next time, so
 * the form starts again whenever its page is left.
 */
export function ParticipantForm(props: Props) {
  const [visit, setVisit] = useState(0);
  useLayoutEffect(() => () => setVisit((n) => n + 1), []);
  return <Form key={visit} {...props} />;
}

/** Creates or edits a participant. A possible duplicate is shown before anything is saved, and needs a reason to go ahead. */
function Form({ action, countries, today, initial, hidden, submitLabel, cancelHref }: Props) {
  const [state, formAction, pending] = useActionState<ParticipantFormState, FormData>(action, {});
  const errors = state.fieldErrors ?? {};
  // Unique per form: a hidden page may hold another one, and labels must not point into it.
  const uid = useId();
  const idOf = (name: string) => `${uid}-${name}`;
  const value = (field: ParticipantField) => state.values?.[field] ?? initial?.[field] ?? "";
  const matches = state.matches ?? [];

  const text = (field: ParticipantField, props: React.ComponentProps<typeof Input> = {}, hint?: string) => (
    <FormField id={idOf(field)} label={FIELD_LABELS[field]} errors={errors[field]} hint={hint}>
      <Input id={idOf(field)} name={field} autoComplete="off" defaultValue={value(field)} {...fieldAria(idOf(field), errors[field], !!hint)} {...props} />
    </FormField>
  );

  return (
    <form action={formAction} className="grid gap-6" noValidate>
      {hidden && Object.entries(hidden).map(([name, v]) => <input key={name} type="hidden" name={name} value={v} />)}
      {state.error && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden />
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}

      <fieldset className="grid gap-4">
        <legend className="mb-3 text-sm font-semibold">Identity and contact</legend>
        <div className="grid items-start gap-4 sm:grid-cols-3">
          {text("firstName", { required: true, maxLength: 100 })}
          {text("middleName", { maxLength: 100 }, "Optional")}
          {text("lastName", { required: true, maxLength: 100 })}
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <div className="grid gap-1">
            {text("email", { type: "email", maxLength: 254 }, "Optional. Each address can belong to one participant.")}
            {state.emailOwner && (
              <Link href={`/admin/participants/${state.emailOwner.id}`} className="text-sm text-primary underline-offset-4 hover:underline">
                Open {state.emailOwner.participantNumber}
              </Link>
            )}
          </div>
          {text("phone", { type: "tel", maxLength: 40 }, "Optional. Include the country code if you can.")}
        </div>
      </fieldset>

      <fieldset className="grid gap-4">
        <legend className="mb-1 text-sm font-semibold">Personal details</legend>
        <p className="text-sm text-muted-foreground">All optional. Only staff who can edit participants see these.</p>
        <div className="grid items-start gap-4 sm:grid-cols-3">
          {text("dateOfBirth", { type: "date", min: EARLIEST_DATE_OF_BIRTH, max: today })}
          {/* React resets a select to its first render's value after an action, so a new value needs a new element. */}
          <FormField id={idOf("gender")} label={FIELD_LABELS.gender} errors={errors.gender}>
            <NativeSelect key={value("gender")} id={idOf("gender")} name="gender" defaultValue={value("gender")} {...fieldAria(idOf("gender"), errors.gender)}>
              <option value="">Not recorded</option>
              {GENDERS.map((g) => <option key={g} value={g}>{GENDER_LABELS[g]}</option>)}
            </NativeSelect>
          </FormField>
          <FormField id={idOf("nationality")} label={FIELD_LABELS.nationality} errors={errors.nationality}>
            <NativeSelect key={value("nationality")} id={idOf("nationality")} name="nationality" defaultValue={value("nationality")} {...fieldAria(idOf("nationality"), errors.nationality)}>
              <option value="">Not recorded</option>
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </NativeSelect>
          </FormField>
        </div>
        <FormField id={idOf("address")} label={FIELD_LABELS.address} errors={errors.address}>
          <Textarea id={idOf("address")} name="address" autoComplete="off" maxLength={500} rows={3} defaultValue={value("address")} {...fieldAria(idOf("address"), errors.address)} />
        </FormField>
      </fieldset>

      {matches.length > 0 && (
        <section role="alert" aria-labelledby={idOf("duplicates")} className="grid gap-4 rounded-xl border border-amber-500/60 bg-amber-50 p-4 dark:bg-amber-950/30">
          <div className="flex gap-3">
            <TriangleAlert className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
            <div className="space-y-1 text-sm">
              <h2 id={idOf("duplicates")} className="font-semibold">Nothing was saved: this person may already be registered</h2>
              <p>Open each record and compare. If it is the same person, use the existing record.</p>
            </div>
          </div>
          <ul className="divide-y rounded-lg border bg-background text-sm">
            {matches.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <input type="hidden" name="acknowledgedId" value={m.id} />
                <span className="wrap-anywhere">
                  <Link href={`/admin/participants/${m.id}`} target="_blank" className="font-medium text-primary underline-offset-4 hover:underline">
                    {m.name} ({m.participantNumber})<span className="sr-only"> (opens in a new tab)</span>
                  </Link>
                  <span className="text-muted-foreground"> · {m.rules.map((r) => RULE_LABELS[r]).join(", ")}</span>
                </span>
                <StatusBadge status={m.status} />
              </li>
            ))}
          </ul>
          <FormField id={idOf("overrideReason")} label="Why is this a different person?" errors={state.reasonError ? [state.reasonError] : undefined} hint="Required to save anyway. Your reason is kept in the audit log.">
            <Textarea
              id={idOf("overrideReason")}
              name="overrideReason"
              rows={2}
              maxLength={500}
              required
              className="bg-background"
              defaultValue={state.reason}
              aria-invalid={state.reasonError ? true : undefined}
              aria-describedby={state.reasonError ? errorId(idOf("overrideReason")) : `${idOf("overrideReason")}-hint`}
            />
          </FormField>
        </section>
      )}

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {matches.length > 0 ? "Save as a different person" : submitLabel}
        </Button>
        <Button asChild variant="ghost"><Link href={cancelHref}>Cancel</Link></Button>
      </div>
    </form>
  );
}
