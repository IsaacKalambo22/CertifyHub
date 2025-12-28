import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { assignRoleConfirmation, revokeRoleConfirmation } from "@/components/admin/confirmations";
import { formatDateTime, fullName, StatusBadge } from "@/components/admin/display";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  changeRoleAction,
  resendInvitationAction,
  revokeInvitationAction,
  setStatusAction,
} from "@/lib/auth/actions/admin-users";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { listAuditEntries } from "@/modules/audit";
import { getUserForAdmin, identityDeps } from "@/modules/identity/server";

export const metadata: Metadata = { title: "User" };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const NOTICES: Record<string, { tone: "ok" | "error"; text: string }> = {
  invited: { tone: "ok", text: "Invitation sent." },
  "invited-email-failed": {
    tone: "error",
    text: "The invitation was created, but the email couldn’t be sent. Use “Resend invitation” to try again.",
  },
};

export default function UserPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <div className="max-w-4xl space-y-6">
      <Link href="/admin/users" className="text-sm text-primary underline-offset-4 hover:underline">← Users</Link>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <UserDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function UserDetail({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const actor = await requirePermissionForPage("users.manage");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const view = await getUserForAdmin(identityDeps, { userId: actor.userId, organisationId: actor.organisationId }, id);
  if (!view) notFound();
  const { user, invitation } = view;
  const notice = NOTICES[typeof sp.notice === "string" ? sp.notice : ""];
  const canAudit = actor.permissions.has("audit.read");

  return (
    <>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{fullName(user) || user.email}</h1>
          <StatusBadge status={user.status} />
          {view.isSelf && <Badge variant="outline">You</Badge>}
        </div>
        <p className="text-muted-foreground">
          {user.email} · {user.emailVerified ? "email verified" : "email not verified"} · last sign-in {formatDateTime(user.lastLoginAt)}
        </p>
      </div>

      {notice && (
        <Alert variant={notice.tone === "error" ? "destructive" : "default"} role={notice.tone === "error" ? "alert" : "status"}>
          {notice.tone === "error" ? <AlertCircle aria-hidden /> : <CheckCircle2 aria-hidden />}
          <AlertDescription>{notice.text}</AlertDescription>
        </Alert>
      )}

      {user.status === "INVITED" && (
        <Card>
          <CardHeader>
            <CardTitle><h2>Invitation</h2></CardTitle>
            <CardDescription>
              {invitation
                ? `Sent ${formatDateTime(invitation.createdAt)}. The link is valid until ${formatDateTime(invitation.expiresAt)}; resending issues a new link and cancels this one.`
                : "There is no pending invitation, so this person can’t set up their account until you send one."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            {!view.canChangeStatus && (
              <p className="text-sm text-muted-foreground">This user holds roles you can’t manage, so you can’t change their invitation.</p>
            )}
            {view.canChangeStatus && !invitation && (
              <ActionForm action={resendInvitationAction} fields={{ userId: user.id }}>Send new invitation</ActionForm>
            )}
            {view.canChangeStatus && invitation && (
              <>
                <ActionForm action={resendInvitationAction} fields={{ userId: user.id }}>Resend invitation</ActionForm>
                <ActionForm
                  action={revokeInvitationAction}
                  fields={{ userId: user.id, invitationId: invitation.id }}
                  variant="ghost"
                  confirm={{
                    title: "Revoke this invitation?",
                    description: `The link sent to ${user.email} will stop working. You can send a new invitation later.`,
                    action: "Revoke invitation",
                    destructive: true,
                  }}
                >
                  Revoke invitation
                </ActionForm>
              </>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle><h2>Account status</h2></CardTitle>
          <CardDescription>
            {view.isSelf
              ? "You can’t change your own status."
              : !view.canChangeStatus
                ? "This user holds roles you can’t manage, so you can’t change their status."
                : user.status === "DISABLED"
                  ? "Disabled users can’t sign in."
                  : "Disabling signs the user out everywhere and revokes any pending invitation."}
          </CardDescription>
        </CardHeader>
        {view.canChangeStatus && (
          <CardContent>
            {user.status === "DISABLED" ? (
              <ActionForm action={setStatusAction} fields={{ userId: user.id, status: "ACTIVE" }}>Re-enable account</ActionForm>
            ) : (
              <ActionForm
                action={setStatusAction}
                fields={{ userId: user.id, status: "DISABLED" }}
                variant="destructive"
                confirm={{
                  title: "Disable this account?",
                  description: `${user.email} will be signed out everywhere and can’t sign in until you re-enable the account.`,
                  action: "Disable account",
                  destructive: true,
                }}
              >
                Disable account
              </ActionForm>
            )}
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle><h2>Roles</h2></CardTitle>
          <CardDescription>Permissions come only from roles. Changes apply on the user’s next request.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {view.roles.map((role) => {
              const held = user.roleKeys.includes(role.key);
              return (
                <li key={role.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <div className="flex items-center gap-2 font-medium">
                      <Link href={`/admin/roles/${role.key}`} className="underline-offset-4 hover:underline">{role.name}</Link>
                      {held && <Badge>Assigned</Badge>}
                    </div>
                    <p className="text-sm text-muted-foreground">{role.description}</p>
                  </div>
                  {role.grantable ? (
                    <ActionForm
                      action={changeRoleAction}
                      fields={{ userId: user.id, roleKey: role.key, grant: held ? "0" : "1" }}
                      variant={held ? "ghost" : "outline"}
                      confirm={held ? revokeRoleConfirmation(role.name, user.email) : assignRoleConfirmation(role, user.email)}
                    >
                      {held ? "Revoke" : "Assign"}
                      <span className="sr-only"> {role.name}</span>
                    </ActionForm>
                  ) : (
                    <span className="text-xs text-muted-foreground">{view.isSelf ? "Your own role" : "Not allowed"}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      {canAudit && (
        <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-muted" />}>
          <Activity organisationId={actor.organisationId} userId={user.id} invitationIds={view.invitationIds} />
        </Suspense>
      )}
    </>
  );
}

async function Activity({ organisationId, userId, invitationIds }: { organisationId: string; userId: string; invitationIds: string[] }) {
  const entries = await listAuditEntries({ organisationId, entityIds: [userId, ...invitationIds], actorId: userId, limit: 50 });
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Activity</h2></CardTitle>
        <CardDescription>The latest 50 audit entries about or by this user.</CardDescription>
      </CardHeader>
      <CardContent>
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
        ) : (
          <ol className="divide-y text-sm">
            {entries.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  <code className="text-xs">{e.action}</code>
                  {Object.keys(e.metadata).length > 0 && (
                    <span className="text-muted-foreground"> · {Object.entries(e.metadata).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`).join(" · ")}</span>
                  )}
                  <span className="text-muted-foreground"> · by {e.actor ? e.actor.name ?? e.actor.email : "system"}</span>
                </span>
                <time dateTime={e.at.toISOString()} className="text-muted-foreground">{formatDateTime(e.at)}</time>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
