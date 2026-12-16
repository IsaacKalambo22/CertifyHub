"use client";

import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/lib/auth/actions/session";

/**
 * Signs out, then loads the sign-in page as a new document. Next.js keeps
 * visited pages in memory, so an in-app redirect would leave participants'
 * details in the browser for whoever uses it next.
 */
export function SignOutButton() {
  return (
    <form
      action={async () => {
        await logoutAction();
        window.location.replace("/login");
      }}
    >
      <Button type="submit" variant="ghost" size="sm">
        <LogOut aria-hidden />
        Sign out
      </Button>
    </form>
  );
}
