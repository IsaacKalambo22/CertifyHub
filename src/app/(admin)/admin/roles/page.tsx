import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { identityDeps, listRolesForAdmin } from "@/modules/identity/server";

export const metadata: Metadata = { title: "Roles" };

export default function RolesPage() {
  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Roles</h1>
        <p className="text-muted-foreground">
          System roles and their permissions are fixed. Assign or revoke roles from a user’s page.
        </p>
      </div>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
        <RolesTable />
      </Suspense>
    </div>
  );
}

async function RolesTable() {
  const actor = await requirePermissionForPage("users.manage");
  const roles = await listRolesForAdmin(identityDeps, { userId: actor.userId, organisationId: actor.organisationId });
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="w-full text-sm">
        <caption className="sr-only">Roles</caption>
        <thead className="bg-muted/50 text-left">
          <tr>
            <th scope="col" className="px-4 py-2 font-medium">Role</th>
            <th scope="col" className="px-4 py-2 font-medium">Permissions</th>
            <th scope="col" className="px-4 py-2 font-medium">Members</th>
          </tr>
        </thead>
        <tbody>
          {roles.map((role) => (
            <tr key={role.key} className="border-t">
              <td className="px-4 py-2">
                <Link href={`/admin/roles/${role.key}`} className="font-medium text-primary underline-offset-4 hover:underline">{role.name}</Link>
                <div className="flex items-center gap-2 text-muted-foreground">
                  <code className="text-xs">{role.key}</code>
                  {role.isSystem && <Badge variant="outline">System</Badge>}
                </div>
                {role.description && <p className="text-muted-foreground">{role.description}</p>}
              </td>
              <td className="px-4 py-2">{role.permissions.length}</td>
              <td className="px-4 py-2">{role.memberCount}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
