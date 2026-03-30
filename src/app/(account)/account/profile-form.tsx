"use client";

import { useActionState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { updateProfileAction, type ProfileState } from "@/lib/auth/actions/account";

export function ProfileForm({ firstName, lastName }: { firstName: string; lastName: string }) {
  const [state, formAction, pending] = useActionState<ProfileState, FormData>(updateProfileAction, {});
  const errors = state.fieldErrors ?? {};
  const values = state.values ?? { firstName, lastName };

  return (
    <form action={formAction} className="grid gap-4" noValidate>
      {state.message && (
        <Alert role="status">
          <CheckCircle2 aria-hidden />
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="firstName" label="First name" errors={errors.firstName}>
          <Input id="firstName" name="firstName" autoComplete="given-name" required maxLength={100} defaultValue={values.firstName} {...fieldAria("firstName", errors.firstName)} />
        </FormField>
        <FormField id="lastName" label="Last name" errors={errors.lastName}>
          <Input id="lastName" name="lastName" autoComplete="family-name" required maxLength={100} defaultValue={values.lastName} {...fieldAria("lastName", errors.lastName)} />
        </FormField>
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Save changes
        </Button>
      </div>
    </form>
  );
}
