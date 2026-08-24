import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";

/** Label + control + first error, wired with aria-describedby. The control must use `errorId(id)` when invalid. */
export function FormField({
  id,
  label,
  errors,
  hint,
  children,
}: {
  id: string;
  label: string;
  errors?: string[];
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !errors?.length && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {errors?.[0] && (
        <p id={errorId(id)} className="text-sm text-destructive">
          {errors[0]}
        </p>
      )}
    </div>
  );
}

export const errorId = (id: string) => `${id}-error`;

/** aria attributes for a control inside FormField. */
export function fieldAria(id: string, errors?: string[], hint?: boolean) {
  const invalid = !!errors?.length;
  return {
    "aria-invalid": invalid || undefined,
    "aria-describedby": invalid ? errorId(id) : hint ? `${id}-hint` : undefined,
  };
}
