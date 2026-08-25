"use client";

import { useActionState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { PasswordInput } from "@/components/forms/password-input";
import { acceptInvitationAction, type AcceptInvitationState } from "@/lib/auth/actions/invitation";
import { PASSWORD_MIN } from "@/modules/identity";

/** The invitation token stays in its HttpOnly cookie; it is never part of this form. */
export function AcceptInvitationForm({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState<AcceptInvitationState, FormData>(acceptInvitationAction, {});
  const errors = state.fieldErrors ?? {};

  if (state.invalidLink) {
    return (
      <Alert variant="destructive" role="alert">
        <AlertCircle aria-hidden />
        <AlertDescription>
          This invitation link is invalid, has expired or was already used. Ask your administrator to send a new
          invitation.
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
      <FormField id="email" label="Email">
        {/* Shown for password managers; not submitted or trusted. */}
        <Input id="email" type="email" autoComplete="username" value={email} readOnly disabled />
      </FormField>
      <FormField id="password" label="Password" errors={errors.password} hint={`At least ${PASSWORD_MIN} characters.`}>
        <PasswordInput id="password" name="password" autoComplete="new-password" required {...fieldAria("password", errors.password, true)} />
      </FormField>
      <FormField id="confirmPassword" label="Confirm password" errors={errors.confirmPassword}>
        <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" required {...fieldAria("confirmPassword", errors.confirmPassword)} />
      </FormField>
      <Button type="submit" disabled={pending} className="w-full">
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Activate account
      </Button>
    </form>
  );
}
