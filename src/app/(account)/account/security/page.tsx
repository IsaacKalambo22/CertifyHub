import type { Metadata } from "next";
import { Suspense } from "react";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { signOutEverywhereAction } from "@/lib/auth/actions/account";
import { requireActorForPage } from "@/lib/auth/dal";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Security" };

export default function SecurityPage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
      <Security />
    </Suspense>
  );
}

async function Security() {
  const actor = await requireActorForPage();

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Change password</h2>
          </CardTitle>
          <CardDescription>Changing your password signs you out on every device, including this one.</CardDescription>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm email={actor.email} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Sign out everywhere</h2>
          </CardTitle>
          <CardDescription>
            Ends every session on every device, including this one. Use it if you signed in on a shared or lost device.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={signOutEverywhereAction}>
            <Button type="submit" variant="outline">
              <LogOut aria-hidden />
              Sign out everywhere
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
