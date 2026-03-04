import Link from "next/link";
import { LogOut, UserCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/lib/auth/actions/session";
import type { Actor } from "@/lib/auth/dal";

export function UserMenu({ actor }: { actor: Pick<Actor, "name" | "email"> }) {
  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right text-sm leading-tight sm:block">
        <div className="font-medium">{actor.name ?? actor.email}</div>
        {actor.name && <div className="text-muted-foreground">{actor.email}</div>}
      </div>
      <Button asChild variant="ghost" size="sm">
        <Link href="/account">
          <UserCog aria-hidden />
          Account
        </Link>
      </Button>
      <form action={logoutAction}>
        <Button type="submit" variant="ghost" size="sm">
          <LogOut aria-hidden />
          Sign out
        </Button>
      </form>
    </div>
  );
}
