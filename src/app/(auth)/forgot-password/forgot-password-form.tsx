"use client";

import { useActionState } from "react";
import { AlertCircle, Loader2, MailCheck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { forgotPasswordAction, type ForgotPasswordState } from "@/lib/auth/actions/password";
import { PASSWORD_RESET_TTL_MINUTES } from "@/modules/identity";

export function ForgotPasswordForm() {
  const [state, formAction, pending] = useActionState<ForgotPasswordState, FormData>(forgotPasswordAction, {});

  if (state.done) {
    // Deliberately the same for every address, and never claims that an email was sent.
    return (
      <Alert role="status">
        <MailCheck aria-hidden />
        <AlertTitle>Check your email</AlertTitle>
        <AlertDescription>
          If an account exists for {state.done.email}, we’ll email a link to reset its password. The link expires in{" "}
          {PASSWORD_RESET_TTL_MINUTES} minutes. If nothing arrives within a few minutes, check your spam folder or try
          again.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <form action={formAction} className="grid gap-4" noValidate>
      {state.error && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden />
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      <FormField id="email" label="Email" errors={state.fieldErrors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={state.email} {...fieldAria("email", state.fieldErrors?.email)} />
      </FormField>
      <Button type="submit" disabled={pending} className="w-full">
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Send reset link
      </Button>
    </form>
  );
}
