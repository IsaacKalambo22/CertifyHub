import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { grantableRoles, identityDeps } from "@/modules/identity/server";
import { INVITATION_TTL_HOURS } from "@/modules/identity";
import { InviteUserForm } from "./invite-user-form";

export const metadata: Metadata = { title: "Invite user" };

export default function InviteUserPage() {
  return (
    <div className="max-w-2xl space-y-6">
      <Link href="/admin/users" className="text-sm text-primary underline-offset-4 hover:underline">← Users</Link>
      <Card>
        <CardHeader>
          <CardTitle><h1>Invite user</h1></CardTitle>
          <CardDescription>
            They’ll get an email to set a password. The link expires after {INVITATION_TTL_HOURS / 24} days; the roles
            take effect once they accept.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<div className="h-80 animate-pulse rounded-lg bg-muted" />}>
            <InviteForm />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}

async function InviteForm() {
  const actor = await requirePermissionForPage("users.manage");
  const roles = await grantableRoles(identityDeps, { userId: actor.userId, organisationId: actor.organisationId });
  return (
    <InviteUserForm
      roles={roles.map((r) => ({ key: r.key, name: r.name, description: r.description, permissionCount: r.permissions.length, grantable: r.grantable }))}
    />
  );
}
