import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  Archive,
  BookOpen,
  CalendarCheck,
  CalendarPlus,
  CirclePlay,
  ClipboardCheck,
  ClipboardList,
  Hourglass,
  GraduationCap,
  MailQuestion,
  MailX,
  Megaphone,
  ShieldAlert,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { describeActivity, subjectName } from "@/components/admin/activity-text";
import { DailyColumns } from "@/components/admin/daily-columns";
import { formatDateTime } from "@/components/admin/display";
import { StatTile } from "@/components/admin/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireActorForPage, type Actor } from "@/lib/auth/dal";
import { isStaff, ROLES, type RoleKey } from "@/lib/permissions";
import { countAuditEntries, listRecentActivity } from "@/modules/audit";
import { getUserOverview, identityDeps, listRolesForAdmin } from "@/modules/identity/server";
import { getParticipantOverview, PARTICIPANT_OVERVIEW_DAYS, participantDeps } from "@/modules/participants/server";
import { getProgrammeOverview, programmeDeps } from "@/modules/programmes/server";
import { enrolmentDeps, getEnrolmentOverview } from "@/modules/enrolments/server";
import { importTypesFor } from "@/modules/imports";

export const metadata: Metadata = { title: "Dashboard" };

/*
 * Each section shows figures only to people who hold the permission behind
 * them, and only figures that exist. Later modules add their own sections
 * (PRD §8: results, certificates, verification).
 */
export default function AdminDashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}

const roleName = (key: string) => ROLES[key as RoleKey]?.name ?? key;

async function Dashboard() {
  const actor = await requireActorForPage();
  if (!isStaff(actor.permissions)) redirect("/portal/dashboard");
  const managesUsers = actor.permissions.has("users.manage");
  const readsAudit = actor.permissions.has("audit.read");
  const readsParticipants = actor.permissions.has("participants.read");
  const readsProgrammes = actor.permissions.has("programmes.read");
  const readsEnrolments = actor.permissions.has("enrolments.read");
  const runsImports = importTypesFor(actor.permissions).length > 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>Welcome, {actor.name ?? actor.email}.</span>
            {actor.roles.map((role) => (
              <Badge key={role} variant="outline">{roleName(role)}</Badge>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {actor.permissions.has("participants.create") && (
            <Button asChild>
              <Link href="/admin/participants/new">
                <GraduationCap aria-hidden />
                Add participant
              </Link>
            </Button>
          )}
          {actor.permissions.has("programmes.create") && (
            <Button asChild variant={actor.permissions.has("participants.create") ? "outline" : "default"}>
              <Link href="/admin/programmes/new">
                <BookOpen aria-hidden />
                Add programme
              </Link>
            </Button>
          )}
          {managesUsers && (
            <Button asChild variant="outline">
              <Link href="/admin/users/new">
                <UserPlus aria-hidden />
                Invite user
              </Link>
            </Button>
          )}
        </div>
      </div>

      {readsParticipants && (
        <Suspense fallback={<TilesSkeleton />}>
          <ParticipantFigures actor={actor} />
        </Suspense>
      )}

      {readsProgrammes && (
        <Suspense fallback={<TilesSkeleton />}>
          <ProgrammeFigures actor={actor} />
        </Suspense>
      )}

      {readsEnrolments && (
        <Suspense fallback={<TilesSkeleton />}>
          <EnrolmentFigures actor={actor} />
        </Suspense>
      )}

      {managesUsers && (
        <Suspense fallback={<FiguresSkeleton />}>
          <UserFigures actor={actor} readsAudit={readsAudit} />
        </Suspense>
      )}
      {readsAudit && (
        <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-muted" />}>
          <RecentActivity organisationId={actor.organisationId} links={{ user: managesUsers, participant: readsParticipants, programme: readsProgrammes, enrolment: readsEnrolments && readsParticipants && readsProgrammes, import: runsImports }} />
        </Suspense>
      )}
      {!managesUsers && !readsAudit && !readsParticipants && !readsProgrammes && !readsEnrolments && (
        <Card>
          <CardHeader>
            <CardTitle><h2>Nothing to show yet</h2></CardTitle>
            <CardDescription>
              Your role works with results or certificates. Those areas are not available yet;
              their figures will appear here when they are.
            </CardDescription>
          </CardHeader>
        </Card>
      )}
    </div>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

async function ParticipantFigures({ actor }: { actor: Actor }) {
  await connection(); // "recently" depends on the current time
  const p = await getParticipantOverview(participantDeps, { userId: actor.userId, organisationId: actor.organisationId });
  return (
    <section aria-label="Participants at a glance" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatTile label="Participants" value={p.current} icon={GraduationCap} href="/admin/participants" hint={p.inactive ? `${p.active} active, ${p.inactive} inactive` : p.current ? "All active" : "None registered yet"} />
      <StatTile label="Added recently" value={p.addedRecently} icon={CalendarPlus} hint={`In the last ${PARTICIPANT_OVERVIEW_DAYS} days`} />
      <StatTile label="Without an email" value={p.withoutEmail} icon={MailX} href="/admin/participants?email=without" hint="Active and inactive participants" />
      <StatTile label="Archived participants" value={p.archived} icon={Archive} href="/admin/participants?status=archived" hint="Kept, but not in the directory" />
    </section>
  );
}

async function ProgrammeFigures({ actor }: { actor: Actor }) {
  await connection(); // "due to start" depends on today's date
  const p = await getProgrammeOverview(programmeDeps, { userId: actor.userId, organisationId: actor.organisationId });
  return (
    <section aria-label="Programmes at a glance" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatTile label="Programmes" value={p.current} icon={BookOpen} href="/admin/programmes" hint={p.draft ? `${plural(p.draft, "draft", "drafts")}, archived not counted` : "Archived not counted"} />
      <StatTile
        label="Open for enrolment"
        value={p.published}
        icon={Megaphone}
        href="/admin/programmes?status=published"
        hint={p.dueToStart ? `${plural(p.dueToStart, "is", "are")} due to start` : "Published, not started"}
      />
      <StatTile label="In progress" value={p.inProgress} icon={CirclePlay} href="/admin/programmes?status=in_progress" hint="Training under way" />
      <StatTile label="Completed" value={p.completed} icon={CalendarCheck} href="/admin/programmes?status=completed" hint="Not yet archived" />
    </section>
  );
}

async function EnrolmentFigures({ actor }: { actor: Actor }) {
  await connection();
  const e = await getEnrolmentOverview(enrolmentDeps, { userId: actor.userId, organisationId: actor.organisationId });
  return (
    <section aria-label="Enrolments at a glance" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatTile label="Enrolments" value={e.active} icon={ClipboardList} hint="Withdrawn and cancelled not counted" />
      <StatTile label="Awaiting confirmation" value={e.awaitingConfirmation} icon={Hourglass} hint="Self-enrolments for staff to confirm" />
      <StatTile label="Taking part" value={e.enrolled + e.inProgress} icon={CirclePlay} hint={`${e.inProgress} in progress, ${e.enrolled} not started`} />
      <StatTile label="Completed enrolments" value={e.completed} icon={ClipboardCheck} hint="Participants who finished" />
    </section>
  );
}

async function UserFigures({ actor, readsAudit }: { actor: Actor; readsAudit: boolean }) {
  await connection(); // the figures depend on the current time
  const ref = { userId: actor.userId, organisationId: actor.organisationId };
  const dayAgo = new Date(identityDeps.now().getTime() - 24 * 60 * 60 * 1000);
  const [users, roles, failedSignIns] = await Promise.all([
    getUserOverview(identityDeps, ref),
    listRolesForAdmin(identityDeps, ref),
    readsAudit ? countAuditEntries(actor.organisationId, "user.sign_in_failed", dayAgo) : null,
  ]);
  const { usable, expiringSoon, expired } = users.invitations;
  const added = users.newPerDay.reduce((sum, d) => sum + d.count, 0);
  const mostMembers = Math.max(1, ...roles.map((r) => r.memberCount));

  return (
    <>
      <section aria-label="Users at a glance" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Users" value={users.total} icon={Users} href="/admin/users" hint={users.disabled ? `${users.disabled} disabled` : "None disabled"} />
        <StatTile label="Active accounts" value={users.active} icon={UserCheck} href="/admin/users?status=ACTIVE" hint={users.unverified ? `${users.unverified} not verified yet` : "All verified"} />
        <StatTile
          label="Open invitations"
          value={usable}
          icon={MailQuestion}
          href="/admin/users?status=INVITED"
          hint={
            [expired && `${expired} more expired`, expiringSoon && plural(expiringSoon, "expires", "expire") + " within 48 hours"].filter(Boolean).join(" · ") ||
            (usable ? "None expiring soon" : "Nobody is waiting")
          }
        />
        {failedSignIns !== null && <StatTile label="Failed sign-ins" value={failedSignIns} icon={ShieldAlert} hint="In the last 24 hours" />}
      </section>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="overflow-visible [--card-spacing:--spacing(5)] lg:col-span-3">
          <CardHeader>
            <CardTitle><h2>New users</h2></CardTitle>
            <CardDescription>{plural(added, "account", "accounts")} added in the last {users.newPerDay.length} days, registered or invited.</CardDescription>
          </CardHeader>
          <CardContent>
            {added === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">No new users in this period.</p>
            ) : (
              <DailyColumns data={users.newPerDay} unit={["new user", "new users"]} caption="New users per day" />
            )}
          </CardContent>
        </Card>
        <Card className="[--card-spacing:--spacing(5)] lg:col-span-2">
          <CardHeader>
            <CardTitle><h2>Users by role</h2></CardTitle>
            <CardDescription>A person can hold several roles.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-3">
              {roles.toSorted((a, b) => b.memberCount - a.memberCount || a.name.localeCompare(b.name)).map((role) => (
                <li key={role.key} className="space-y-1.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <Link href={`/admin/roles/${role.key}`} className="underline-offset-4 hover:underline">{role.name}</Link>
                    <span className="font-medium tabular-nums">{role.memberCount}</span>
                  </div>
                  <div className="h-2 border-l" aria-hidden>
                    {role.memberCount > 0 && <div className="h-full rounded-r-[4px] bg-chart-1" style={{ width: `${(role.memberCount / mostMembers) * 100}%` }} />}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

const SUBJECT_PATHS = { user: "users", participant: "participants", programme: "programmes", enrolment: "enrolments", import: "imports" } as const;

async function RecentActivity({ organisationId, links }: { organisationId: string; links: Record<keyof typeof SUBJECT_PATHS, boolean> }) {
  const entries = await listRecentActivity(organisationId, 10);
  return (
    <Card className="[--card-spacing:--spacing(5)]">
      <CardHeader>
        <CardTitle><h2>Recent activity</h2></CardTitle>
        <CardDescription>The latest changes in your organisation, without sign-ins.</CardDescription>
      </CardHeader>
      <CardContent>
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
        ) : (
          <ol className="divide-y text-sm">
            {entries.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
                <span className="wrap-anywhere">{describeActivity(entry, roleName)}</span>
                <span className="flex items-center gap-3 text-xs text-muted-foreground">
                  <time dateTime={entry.at.toISOString()}>{formatDateTime(entry.at)}</time>
                  {entry.subject && links[entry.subject.kind] && (
                    <Link href={`/admin/${SUBJECT_PATHS[entry.subject.kind]}/${entry.subject.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                      View<span className="sr-only"> {subjectName(entry.subject)}</span>
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

function TilesSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-hidden>
      {[0, 1, 2, 3].map((i) => <div key={i} className="h-32 animate-pulse rounded-xl bg-muted" />)}
    </div>
  );
}

function FiguresSkeleton() {
  return (
    <div className="space-y-4" aria-hidden>
      <TilesSkeleton />
      <div className="h-80 animate-pulse rounded-xl bg-muted" />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <FiguresSkeleton />
    </div>
  );
}
