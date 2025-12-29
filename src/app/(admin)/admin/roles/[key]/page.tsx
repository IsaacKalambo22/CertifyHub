import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/admin/action-form";
import { revokeRoleConfirmation } from "@/components/admin/confirmations";
import { StatusBadge } from "@/components/admin/display";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { changeRoleAction } from "@/lib/auth/actions/admin-users";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { PERMISSIONS, type Permission } from "@/lib/permissions";
import { getRoleForAdmin, identityDeps } from "@/modules/identity/server";

export const metadata: Metadata = { title: "Role" };

type Params = Promise<{ key: string }>;

export default function RolePage({ params }: { params: Params }) {
  return (
    <div className="max-w-4xl space-y-6">
      <Link href="/admin/roles" className="text-sm text-primary underline-offset-4 hover:underline">← Roles</Link>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <RoleDetail params={params} />
      </Suspense>
    </div>
  );
}

async function RoleDetail({ params }: { params: Params }) {
  const actor = await requirePermissionForPage("users.manage");
  const { key } = await params;
  const view = await getRoleForAdmin(identityDeps, { userId: actor.userId, organisationId: actor.organisationId }, key);
  if (!view) notFound();
  const { role, members } = view;

  return (
    <>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{role.name}</h1>
        <p className="text-muted-foreground">
          <code className="text-xs">{role.key}</code> · {role.description}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle><h2>Permissions ({role.permissions.length})</h2></CardTitle>
          <CardDescription>Defined by the system permission catalogue; not editable.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2 sm:grid-cols-2">
            {role.permissions.map((p) => (
              <li key={p} className="text-sm">
                <code className="text-xs">{p}</code>
                <div className="text-muted-foreground">{PERMISSIONS[p as Permission] ?? ""}</div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle><h2>Members ({members.length})</h2></CardTitle>
          <CardDescription>To assign this role, open the user’s page.</CardDescription>
        </CardHeader>
        <CardContent>
          {members.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody in your organisation holds this role.</p>
          ) : (
            <ul className="divide-y">
              {members.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <Link href={`/admin/users/${m.id}`} className="font-medium text-primary underline-offset-4 hover:underline">{m.name ?? m.email}</Link>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">{m.email} <StatusBadge status={m.status} /></div>
                  </div>
                  {m.canRevoke && (
                    <ActionForm action={changeRoleAction} fields={{ userId: m.id, roleKey: role.key, grant: "0" }} variant="ghost" confirm={revokeRoleConfirmation(role.name, m.email)}>
                      Revoke<span className="sr-only"> from {m.email}</span>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
