"use client";

import { useActionState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AdminActionState } from "@/lib/auth/actions/admin-users";

type Props = {
  action: (prev: AdminActionState, formData: FormData) => Promise<AdminActionState>;
  /** Identifiers sent with the form. The server re-checks every one of them. */
  fields: Record<string, string>;
  children: ReactNode;
  variant?: "default" | "outline" | "destructive" | "ghost";
  size?: "default" | "sm";
  /** Asks for confirmation before submitting (destructive changes). */
  confirm?: string;
  disabled?: boolean;
};

/** A one-button admin form with an inline result message. */
export function ActionForm({ action, fields, children, variant = "outline", size = "sm", confirm, disabled }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (confirm && !window.confirm(confirm)) event.preventDefault();
      }}
      className="flex flex-col items-start gap-1"
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button type="submit" variant={variant} size={size} disabled={disabled || pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        {children}
      </Button>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="text-sm text-muted-foreground">
          {state.ok}
        </p>
      )}
    </form>
  );
}
