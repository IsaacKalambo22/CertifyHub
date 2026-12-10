import type { Metadata } from "next";
import { Suspense } from "react";
import { requireActorForPage } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "My dashboard" };

export default function PortalDashboardPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">My achievements</h1>
      <Suspense fallback={<div className="h-6 w-64 animate-pulse rounded bg-muted" />}>
        <Greeting />
      </Suspense>
      <p className="text-muted-foreground">Your programmes and certificates will appear here.</p>
    </div>
  );
}

async function Greeting() {
  const actor = await requireActorForPage();
  return <p>Welcome, {actor.name ?? actor.email}.</p>;
}
