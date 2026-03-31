import type { Metadata } from "next";
import { Suspense } from "react";
import { BadgeCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireActorForPage } from "@/lib/auth/dal";
import { identityStore } from "@/modules/identity/server";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "Profile" };

export default function ProfilePage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
      <Profile />
    </Suspense>
  );
}

async function Profile() {
  const actor = await requireActorForPage();
  const user = await identityStore.repositories.users.findById(actor.userId);
  if (!user) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Profile</h2>
        </CardTitle>
        <CardDescription>Your name appears on your account and to administrators.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        <div className="grid gap-1 text-sm">
          <span className="font-medium">Email</span>
          <span className="flex items-center gap-1.5">
            {user.email}
            <BadgeCheck className="size-4 text-primary" aria-hidden />
            <span className="sr-only">(verified)</span>
          </span>
          <span className="text-muted-foreground">To change your email address, contact your administrator.</span>
        </div>
        <ProfileForm firstName={user.firstName} lastName={user.lastName} />
      </CardContent>
    </Card>
  );
}
