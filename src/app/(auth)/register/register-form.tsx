"use client";

import { useActionState } from "react";
import Link from "next/link";
import { AlertCircle, Loader2, MailCheck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { PasswordInput } from "@/components/forms/password-input";
import { registerAction, type RegisterState } from "@/lib/auth/actions/registration";
import { PASSWORD_MIN } from "@/modules/identity";

export function RegisterForm() {
  const [state, formAction, pending] = useActionState<RegisterState, FormData>(registerAction, {});
  const errors = state.fieldErrors ?? {};

  if (state.done) {
    return (
      <div className="grid gap-4" role="status">
        {state.done.emailSent ? (
          <Alert>
            <MailCheck aria-hidden />
            <AlertTitle>Check your email</AlertTitle>
            <AlertDescription>
              We sent an email to {state.done.email} with the next step. If you created a new account, open the link in
              it to verify your address; it expires in 24 hours.
            </AlertDescription>
          </Alert>
        ) : (
          <Alert variant="destructive">
            <AlertCircle aria-hidden />
            <AlertTitle>We couldn’t send the email</AlertTitle>
            <AlertDescription>
              We couldn’t send an email to {state.done.email} just now. If you created a new account, sign in and
              request a new verification link.
            </AlertDescription>
          </Alert>
        )}
        <Button asChild className="w-full">
          <Link href="/login">Go to sign in</Link>
        </Button>
      </div>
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
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="firstName" label="First name" errors={errors.firstName}>
          <Input id="firstName" name="firstName" autoComplete="given-name" required maxLength={100} defaultValue={state.values?.firstName} {...fieldAria("firstName", errors.firstName)} />
        </FormField>
        <FormField id="lastName" label="Last name" errors={errors.lastName}>
          <Input id="lastName" name="lastName" autoComplete="family-name" required maxLength={100} defaultValue={state.values?.lastName} {...fieldAria("lastName", errors.lastName)} />
        </FormField>
      </div>
      <FormField id="email" label="Email" errors={errors.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={state.values?.email} {...fieldAria("email", errors.email)} />
      </FormField>
      <FormField id="password" label="Password" errors={errors.password} hint={`At least ${PASSWORD_MIN} characters.`}>
        <PasswordInput id="password" name="password" autoComplete="new-password" required {...fieldAria("password", errors.password, true)} />
      </FormField>
      <FormField id="confirmPassword" label="Confirm password" errors={errors.confirmPassword}>
        <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" required {...fieldAria("confirmPassword", errors.confirmPassword)} />
      </FormField>
      <Button type="submit" disabled={pending} className="w-full">
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Create account
      </Button>
    </form>
  );
}
