"use client";

import { useActionState } from "react";
import Link from "next/link";
import { AlertCircle, Loader2, MailCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { confirmEmailAction, type ConfirmEmailState } from "@/lib/auth/actions/verification";

/** The token stays in its HttpOnly cookie; this form only asks the server to use it. */
export function ConfirmEmailForm() {
  const [state, formAction, pending] = useActionState<ConfirmEmailState, FormData>(confirmEmailAction, {});

  if (state.result === "verified") {
    return (
      <div className="grid gap-4" role="status">
        <Alert>
          <MailCheck aria-hidden />
          <AlertDescription>Your email address is verified.</AlertDescription>
        </Alert>
        <Button asChild className="w-full">
          <Link href="/dashboard">Continue</Link>
        </Button>
      </div>
    );
  }

  if (state.result === "invalid") {
    return (
      <div className="grid gap-4" role="alert">
        <Alert variant="destructive">
          <AlertCircle aria-hidden />
          <AlertDescription>
            This verification link is invalid, has expired or was already used. Sign in to request a new one.
          </AlertDescription>
        </Alert>
        <Button asChild variant="outline" className="w-full">
          <Link href="/verify-email">Request a new link</Link>
        </Button>
      </div>
    );
  }

  return (
    <form action={formAction} className="grid gap-4">
      <p className="text-sm text-muted-foreground">Confirm that this is your email address to finish setting up your account.</p>
      <Button type="submit" disabled={pending} className="w-full">
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Confirm my email address
      </Button>
    </form>
  );
}
