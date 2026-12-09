import Link from "next/link";
import { Button } from "@/components/ui/button";
import { BrandLink } from "./brand";
import { MobileNav } from "./mobile-nav";
import { Container } from "./section-heading";
import { SECTION_LINKS } from "./site-nav";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-slate-200/70 bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
      <Container className="relative flex h-16 items-center justify-between gap-6">
        <BrandLink />

        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {SECTION_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="hidden md:block">
          <Button asChild className="h-9 px-4">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>

        <MobileNav />
      </Container>
    </header>
  );
}
