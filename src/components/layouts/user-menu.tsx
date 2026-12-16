import Link from "next/link";
import { UserCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Actor } from "@/lib/auth/dal";
import { SignOutButton } from "./sign-out-button";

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
      <SignOutButton />
    </div>
  );
}
