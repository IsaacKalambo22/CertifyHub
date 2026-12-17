"use client";

import { useActionState, useId } from "react";
import { Loader2 } from "lucide-react";
import { errorId, FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { changeEnrolmentStatusAction, type EnrolmentStatusState } from "@/modules/enrolments/actions/enrolments";

/** Withdrawing or cancelling: a final step, so it is explained before it happens. */
export function ReasonForm({ id, action, label, hint }: { id: string; action: "withdraw" | "cancel"; label: string; hint: string }) {
  const [state, formAction, pending] = useActionState<EnrolmentStatusState, FormData>(changeEnrolmentStatusAction, {});
  const uid = useId();
  const field = `${uid}-reason`;
  return (
    <form action={formAction} className="grid gap-3" noValidate>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="action" value={action} />
      <FormField id={field} label={`Reason (${label.toLowerCase()})`} errors={state.reasonError ? [state.reasonError] : undefined} hint={hint}>
        <Textarea
          id={field}
          name="reason"
          rows={2}
          maxLength={500}
          required
          defaultValue={state.reason}
          aria-invalid={state.reasonError ? true : undefined}
          aria-describedby={state.reasonError ? errorId(field) : `${field}-hint`}
        />
      </FormField>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="outline" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {label}
        </Button>
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        {state.ok && <p role="status" className="text-sm text-muted-foreground">{state.ok}</p>}
      </div>
    </form>
  );
}
