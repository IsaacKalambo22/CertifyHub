"use client";

import { useActionState, useId, useLayoutEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Loader2 } from "lucide-react";
import { fieldAria, FormField } from "@/components/forms/form-field";
import { NativeSelect } from "@/components/forms/native-select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CODE_MAX, DELIVERY_MODES, EARLIEST_DATE, GRADING_MODES, LATEST_DATE, type ProgrammeField } from "@/modules/programmes";
import type { ProgrammeFormState } from "@/modules/programmes/actions/programmes";
import { DELIVERY_LABELS, FIELD_LABELS, GRADING_LABELS } from "./programme-text";

type Props = {
  action: (prev: ProgrammeFormState, formData: FormData) => Promise<ProgrammeFormState>;
  initial?: Record<ProgrammeField, string>;
  /** Editing: which record, and the version this form was filled from. */
  hidden?: { id: string; expectedUpdatedAt: string };
  /** Published or later: the code can't change, and the grading must stay complete. */
  published?: boolean;
  submitLabel: string;
  cancelHref: string;
};

/** The form starts again whenever its page is left, so an old error is never shown next time. */
export function ProgrammeForm(props: Props) {
  const [visit, setVisit] = useState(0);
  useLayoutEffect(() => () => setVisit((n) => n + 1), []);
  return <Form key={visit} {...props} />;
}

function Form({ action, initial, hidden, published = false, submitLabel, cancelHref }: Props) {
  const [state, formAction, pending] = useActionState<ProgrammeFormState, FormData>(action, {});
  const errors = state.fieldErrors ?? {};
  const uid = useId();
  const idOf = (name: string) => `${uid}-${name}`;
  const value = (field: ProgrammeField) => state.values?.[field] ?? initial?.[field] ?? "";
  // Score fields stay in the form when hidden, so switching back keeps what was typed; the server ignores them for pass/fail.
  const [mode, setMode] = useState(value("gradingMode") || "NUMERICAL");

  const input = (field: ProgrammeField, props: React.ComponentProps<typeof Input> = {}, hint?: string) => (
    <FormField id={idOf(field)} label={FIELD_LABELS[field]} errors={errors[field]} hint={hint}>
      <Input id={idOf(field)} name={field} autoComplete="off" defaultValue={value(field)} {...fieldAria(idOf(field), errors[field], !!hint)} {...props} />
    </FormField>
  );
  const date = (field: ProgrammeField, hint?: string) => input(field, { type: "date", min: EARLIEST_DATE, max: LATEST_DATE }, hint);
  const score = (field: ProgrammeField) => input(field, { inputMode: "decimal", maxLength: 8 }, published ? undefined : "Can be left empty in a draft");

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
        <legend className="mb-3 text-sm font-semibold">Programme</legend>
        <div className="grid items-start gap-4 sm:grid-cols-3">
          <div className="grid gap-1">
            {input(
              "code",
              { required: true, maxLength: CODE_MAX, readOnly: published, className: "uppercase" },
              published ? "Fixed once published" : "Letters, digits and hyphens, e.g. FA-2027-01",
            )}
            {state.codeOwner && (
              <Link href={`/admin/programmes/${state.codeOwner}`} target="_blank" className="text-sm text-primary underline-offset-4 hover:underline">
                Open that programme<span className="sr-only"> (opens in a new tab)</span>
              </Link>
            )}
          </div>
          <div className="sm:col-span-2">{input("title", { required: true, maxLength: 200 })}</div>
        </div>
        <FormField id={idOf("description")} label={FIELD_LABELS.description} errors={errors.description} hint="Optional">
          <Textarea id={idOf("description")} name="description" rows={3} maxLength={2000} defaultValue={value("description")} {...fieldAria(idOf("description"), errors.description, true)} />
        </FormField>
        <div className="grid items-start gap-4 sm:grid-cols-3">
          {input("provider", { maxLength: 200 }, "Optional. Who delivers the training.")}
          {/* React resets a select to its first render's value after an action, so a new value needs a new element. */}
          <FormField id={idOf("deliveryMode")} label={FIELD_LABELS.deliveryMode} errors={errors.deliveryMode}>
            <NativeSelect key={value("deliveryMode")} id={idOf("deliveryMode")} name="deliveryMode" required defaultValue={value("deliveryMode")} {...fieldAria(idOf("deliveryMode"), errors.deliveryMode)}>
              <option value="" disabled>Choose…</option>
              {DELIVERY_MODES.map((m) => <option key={m} value={m}>{DELIVERY_LABELS[m]}</option>)}
            </NativeSelect>
          </FormField>
          {input("location", { maxLength: 200 }, "Optional. A venue, a city or a link’s name.")}
        </div>
      </fieldset>

      <fieldset className="grid gap-4">
        <legend className="mb-3 text-sm font-semibold">Dates and enrolment</legend>
        <div className="grid items-start gap-4 sm:grid-cols-3">
          {date("startDate", "Optional")}
          {date("endDate", "Optional")}
          {date("registrationDeadline", "Optional. The last day to register.")}
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-3">
          {input("capacity", { inputMode: "numeric", maxLength: 6 }, "Optional. Empty means no limit.")}
          {input("certificateValidityMonths", { inputMode: "numeric", maxLength: 3 }, "Optional, in months. Empty: certificates don’t expire.")}
          <div className="grid gap-2 sm:pt-7">
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="selfEnrolmentEnabled"
                defaultChecked={value("selfEnrolmentEnabled") === "on"}
                key={value("selfEnrolmentEnabled")}
                className="mt-0.5 size-4 accent-primary"
                aria-describedby={idOf("self-hint")}
              />
              <span className="font-medium">Participants can enrol themselves</span>
            </label>
            <p id={idOf("self-hint")} className="text-xs text-muted-foreground">Only while published and before the deadline. Staff confirm each one.</p>
          </div>
        </div>
      </fieldset>

      <fieldset className="grid gap-4">
        <legend className="mb-1 text-sm font-semibold">Grading</legend>
        <p className="text-sm text-muted-foreground">
          {published ? "The grading must stay complete while the programme is published." : "Publishing needs complete grading."}
        </p>
        <div className="grid items-start gap-4 sm:grid-cols-3">
          <FormField id={idOf("gradingMode")} label={FIELD_LABELS.gradingMode} errors={errors.gradingMode}>
            <NativeSelect
              key={value("gradingMode")}
              id={idOf("gradingMode")}
              name="gradingMode"
              defaultValue={mode}
              onChange={(e) => setMode(e.target.value)}
              {...fieldAria(idOf("gradingMode"), errors.gradingMode)}
            >
              {GRADING_MODES.map((m) => <option key={m} value={m}>{GRADING_LABELS[m]}</option>)}
            </NativeSelect>
          </FormField>
          <div hidden={mode !== "NUMERICAL"}>
            <FormField id={idOf("decimalPlaces")} label={FIELD_LABELS.decimalPlaces} errors={errors.decimalPlaces}>
              <NativeSelect key={value("decimalPlaces")} id={idOf("decimalPlaces")} name="decimalPlaces" defaultValue={value("decimalPlaces") || "0"} {...fieldAria(idOf("decimalPlaces"), errors.decimalPlaces)}>
                {["0", "1", "2"].map((d) => <option key={d} value={d}>{d === "0" ? "Whole numbers" : `${d} decimal place${d === "1" ? "" : "s"}`}</option>)}
              </NativeSelect>
            </FormField>
          </div>
        </div>
        <div hidden={mode !== "NUMERICAL"} className="grid items-start gap-4 sm:grid-cols-3">
          {score("minimumScore")}
          {score("maximumScore")}
          {score("passingScore")}
        </div>
        {mode === "PASS_FAIL" && <p className="text-sm text-muted-foreground">Each result is entered as pass or fail; there are no scores.</p>}
      </fieldset>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {submitLabel}
        </Button>
        <Button asChild variant="ghost"><Link href={cancelHref}>Cancel</Link></Button>
      </div>
    </form>
  );
}
