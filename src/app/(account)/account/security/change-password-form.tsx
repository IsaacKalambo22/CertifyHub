"use client";

import { useActionState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { PasswordInput } from "@/components/forms/password-input";
import { changePasswordAction, type ChangePasswordState } from "@/lib/auth/actions/password";
import { PASSWORD_MIN } from "@/modules/identity";

export function ChangePasswordForm({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState<ChangePasswordState, FormData>(changePasswordAction, {});
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="grid gap-4" noValidate>
      {state.error && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden />
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      {/* Lets password managers associate the new password with this account. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <FormField id="currentPassword" label="Current password" errors={errors.currentPassword}>
        <PasswordInput id="currentPassword" name="currentPassword" autoComplete="current-password" required {...fieldAria("currentPassword", errors.currentPassword)} />
      </FormField>
      <FormField id="password" label="New password" errors={errors.password} hint={`At least ${PASSWORD_MIN} characters.`}>
        <PasswordInput id="password" name="password" autoComplete="new-password" required {...fieldAria("password", errors.password, true)} />
      </FormField>
      <FormField id="confirmPassword" label="Confirm new password" errors={errors.confirmPassword}>
        <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" required {...fieldAria("confirmPassword", errors.confirmPassword)} />
      </FormField>
      <div>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Change password
        </Button>
      </div>
    </form>
  );
}
