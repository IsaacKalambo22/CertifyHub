import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireActorForPage } from "@/lib/auth/dal";
import { isStaff } from "@/lib/permissions";

export const metadata: Metadata = { title: "Dashboard" };

export default function AdminDashboardPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <Suspense fallback={<div className="h-32 animate-pulse rounded-xl bg-muted" />}>
        <AccessSummary />
      </Suspense>
    </div>
  );
}

async function AccessSummary() {
  const actor = await requireActorForPage();
  if (!isStaff(actor.permissions)) redirect("/portal/dashboard");

  return (
    <Card>
      <CardHeader>
        <CardTitle>Welcome, {actor.name ?? actor.email}</CardTitle>
        <CardDescription>
          Operational metrics arrive with the participant, programme and certificate modules.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {actor.roles.map((role) => (
            <Badge key={role}>{role}</Badge>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">{actor.permissions.size} permissions granted.</p>
      </CardContent>
    </Card>
  );
}
