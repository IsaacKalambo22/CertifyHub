import type { ReactNode } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const NUMBER = new Intl.NumberFormat("en-GB");

/** One headline figure. With `href`, the whole tile opens the matching list. */
export function StatTile({ label, value, hint, icon: Icon, href }: { label: string; value: number; hint: ReactNode; icon: LucideIcon; href?: string }) {
  return (
    <Card className={cn("relative [--card-spacing:--spacing(5)]", href && "transition-colors hover:bg-muted/40 has-focus-visible:ring-3 has-focus-visible:ring-ring/50")}>
      <CardContent className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          {href ? (
            <Link href={href} className="outline-none after:absolute after:inset-0">{label}</Link>
          ) : (
            <span>{label}</span>
          )}
          <Icon className="size-4 shrink-0" aria-hidden />
        </div>
        <p className="text-3xl font-semibold tracking-tight">{NUMBER.format(value)}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}
