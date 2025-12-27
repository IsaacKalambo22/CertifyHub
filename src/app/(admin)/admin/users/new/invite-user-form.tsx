"use client";

import { useActionState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { inviteUserAction, type InviteFormState } from "@/lib/auth/actions/admin-users";

type RoleOption = { key: string; name: string; description: string | null; permissionCount: number; grantable: boolean };

export function InviteUserForm({ roles }: { roles: RoleOption[] }) {
  const [state, formAction, pending] = useActionState<InviteFormState, FormData>(inviteUserAction, {});
  const errors = state.fieldErrors ?? {};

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
          <Input id="firstName" name="firstName" autoComplete="off" required maxLength={100} defaultValue={state.values?.firstName} {...fieldAria("firstName", errors.firstName)} />
        </FormField>
        <FormField id="lastName" label="Last name" errors={errors.lastName}>
          <Input id="lastName" name="lastName" autoComplete="off" required maxLength={100} defaultValue={state.values?.lastName} {...fieldAria("lastName", errors.lastName)} />
        </FormField>
      </div>
      <FormField id="email" label="Email" errors={errors.email}>
        <Input id="email" name="email" type="email" autoComplete="off" required defaultValue={state.values?.email} {...fieldAria("email", errors.email)} />
      </FormField>
      <fieldset className="grid gap-2" aria-describedby={errors.roleKeys ? "roleKeys-error" : undefined}>
        <legend className="mb-1 text-sm font-medium">Roles</legend>
        {roles.map((role) => (
          <label key={role.key} className={`flex items-start gap-3 rounded-lg border p-3 text-sm ${role.grantable ? "" : "opacity-60"}`}>
            <input type="checkbox" name="roleKeys" value={role.key} disabled={!role.grantable} defaultChecked={state.values?.roleKeys.includes(role.key)} className="mt-0.5 size-4" />
            <span>
              <span className="font-medium">{role.name}</span>
              <span className="block text-muted-foreground">
                {role.description ?? ""} · {role.permissionCount} permission{role.permissionCount === 1 ? "" : "s"}
                {!role.grantable && " · You can’t grant this role"}
              </span>
            </span>
          </label>
        ))}
        {errors.roleKeys?.[0] && <p id="roleKeys-error" className="text-sm text-destructive">{errors.roleKeys[0]}</p>}
      </fieldset>
      <div>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Send invitation
        </Button>
      </div>
    </form>
  );
}
