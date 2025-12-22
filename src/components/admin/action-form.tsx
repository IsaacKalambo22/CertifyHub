"use client";

import { useActionState, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { AdminActionState } from "@/lib/auth/actions/admin-users";

export type Confirmation = {
  title: string;
  description: string;
  /** The confirming button; names the action ("Disable account"), never "OK". */
  action: string;
  destructive?: boolean;
};

type Props = {
  action: (prev: AdminActionState, formData: FormData) => Promise<AdminActionState>;
  /** Identifiers sent with the form. The server re-checks every one of them. */
  fields: Record<string, string>;
  children: ReactNode;
  variant?: "default" | "outline" | "destructive" | "ghost";
  size?: "default" | "sm";
  /** Asks for confirmation in a dialog before submitting (without JavaScript the form submits directly). */
  confirm?: Confirmation;
  disabled?: boolean;
};

/** A one-button admin form with an inline result message. */
export function ActionForm({ action, fields, children, variant = "outline", size = "sm", confirm, disabled }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const [confirming, setConfirming] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const confirmed = useRef(false);
  return (
    <form
      ref={form}
      action={formAction}
      onSubmit={(event) => {
        if (confirm && !confirmed.current) {
          event.preventDefault();
          setConfirming(true);
        }
        confirmed.current = false;
      }}
      className="flex flex-col items-start gap-1"
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button ref={button} type="submit" variant={variant} size={size} disabled={disabled || pending}>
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
      {confirm && (
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent
            onCloseAutoFocus={(event) => {
              // There is no Radix trigger to return to: put focus back on the button that opened the dialog.
              event.preventDefault();
              button.current?.focus();
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>{confirm.title}</AlertDialogTitle>
              <AlertDialogDescription className="wrap-anywhere">{confirm.description}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant={confirm.destructive ? "destructive" : "default"}
                onClick={() => {
                  confirmed.current = true;
                  form.current?.requestSubmit();
                }}
              >
                {confirm.action}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </form>
  );
}
