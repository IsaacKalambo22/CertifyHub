"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmEmailAction } from "@/lib/auth/actions/verification";

/** The token stays in its HttpOnly cookie; this form only asks the server to use it. */
export function ConfirmEmailForm() {
  const [, formAction, pending] = useActionState(confirmEmailAction, undefined);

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
