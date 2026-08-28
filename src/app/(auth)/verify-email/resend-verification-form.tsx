"use client";

import { useActionState } from "react";
import { AlertCircle, Loader2, MailCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { resendVerificationAction, type ResendVerificationState } from "@/lib/auth/actions/verification";

export function ResendVerificationForm() {
  const [state, formAction, pending] = useActionState<ResendVerificationState, FormData>(resendVerificationAction, {});

  return (
    <form action={formAction} className="grid gap-4">
      {state.message && (
        <Alert variant={state.tone === "error" ? "destructive" : "default"} role={state.tone === "error" ? "alert" : "status"}>
          {state.tone === "error" ? <AlertCircle aria-hidden /> : <MailCheck aria-hidden />}
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" variant="outline" disabled={pending} className="w-full">
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Send a new link
      </Button>
    </form>
  );
}
