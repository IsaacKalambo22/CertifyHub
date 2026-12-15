import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { formatDate, fullName, StatusBadge } from "@/components/admin/display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { identityDeps, listRolesForAdmin, listUsers, type UserStatus } from "@/modules/identity/server";

export const metadata: Metadata = { title: "Users" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const STATUSES: UserStatus[] = ["ACTIVE", "INVITED", "DISABLED"];

export default function UsersPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
        <Button asChild>
          <Link href="/admin/users/new">
            <UserPlus aria-hidden />
            Invite user
          </Link>
        </Button>
      </div>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
        <UsersTable searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function UsersTable({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requirePermissionForPage("users.manage");
  const params = await searchParams;
  const query = one(params.q)?.trim() || undefined;
  const roleKey = one(params.role) || undefined;
  const statusParam = one(params.status);
  const status = STATUSES.find((s) => s === statusParam);
  const page = Number.parseInt(one(params.page) ?? "1", 10) || 1;

  const ref = { userId: actor.userId, organisationId: actor.organisationId };
  const [result, roles] = await Promise.all([
    listUsers(identityDeps, ref, { query, roleKey, status, page }),
    listRolesForAdmin(identityDeps, ref),
  ]);
  const roleName = new Map(roles.map((r) => [r.key, r.name]));

  const pageHref = (p: number) => {
    const sp = new URLSearchParams();
    if (query) sp.set("q", query);
    if (roleKey) sp.set("role", roleKey);
    if (status) sp.set("status", status);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return qs ? `/admin/users?${qs}` : "/admin/users";
  };

  return (
    <div className="space-y-4">
      <form method="get" className="flex flex-wrap items-end gap-3" role="search" aria-label="Filter users">
        <div className="grid gap-1">
          <label htmlFor="q" className="text-sm font-medium">Search</label>
          <Input id="q" name="q" type="search" placeholder="Name or email" defaultValue={query} className="w-64" />
        </div>
        <div className="grid gap-1">
          <label htmlFor="role" className="text-sm font-medium">Role</label>
          <select id="role" name="role" defaultValue={roleKey ?? ""} className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50">
            <option value="">All roles</option>
            {roles.map((r) => (
              <option key={r.key} value={r.key}>{r.name}</option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <label htmlFor="status" className="text-sm font-medium">Status</label>
          <select id="status" name="status" defaultValue={status ?? ""} className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50">
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>
            ))}
          </select>
        </div>
        <Button type="submit" variant="outline">Apply</Button>
        {(query || roleKey || status) && (
          <Button asChild variant="ghost">
            <Link href="/admin/users">Clear</Link>
          </Button>
        )}
      </form>

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <caption className="sr-only">Users in your organisation</caption>
          <thead className="bg-muted/50 text-left">
            <tr>
              <th scope="col" className="px-4 py-2 font-medium">Name</th>
              <th scope="col" className="px-4 py-2 font-medium">Roles</th>
              <th scope="col" className="px-4 py-2 font-medium">Status</th>
              <th scope="col" className="px-4 py-2 font-medium">Last sign-in</th>
              <th scope="col" className="px-4 py-2 font-medium">Added</th>
            </tr>
          </thead>
          <tbody>
            {result.items.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">No users match these filters.</td>
              </tr>
            )}
            {result.items.map((u) => (
              <tr key={u.id} className="border-t">
                <td className="px-4 py-2">
                  <Link href={`/admin/users/${u.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                    {fullName(u) || u.email}
                  </Link>
                  <div className="text-muted-foreground">{u.email}</div>
                </td>
                <td className="px-4 py-2">
                  <div className="flex flex-wrap gap-1">
                    {u.roleKeys.length === 0 ? <span className="text-muted-foreground">None</span> : u.roleKeys.map((k) => <Badge key={k} variant="outline">{roleName.get(k) ?? k}</Badge>)}
                  </div>
                </td>
                <td className="px-4 py-2">
                  <div className="flex flex-col items-start gap-1">
                    <StatusBadge status={u.status} />
                    {u.status === "ACTIVE" && !u.emailVerified && <span className="text-xs text-muted-foreground">Email not verified</span>}
                  </div>
                </td>
                <td className="px-4 py-2 whitespace-nowrap">{formatDate(u.lastLoginAt)}</td>
                <td className="px-4 py-2 whitespace-nowrap">{formatDate(u.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <nav aria-label="Pagination" className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">
          {result.total} user{result.total === 1 ? "" : "s"} · page {result.page} of {result.pageCount}
        </span>
        <div className="flex gap-2">
          {result.page > 1 && (
            <Button asChild variant="outline" size="sm"><Link href={pageHref(result.page - 1)}>Previous</Link></Button>
          )}
          {result.page < result.pageCount && (
            <Button asChild variant="outline" size="sm"><Link href={pageHref(result.page + 1)}>Next</Link></Button>
          )}
        </div>
      </nav>
    </div>
  );
}
