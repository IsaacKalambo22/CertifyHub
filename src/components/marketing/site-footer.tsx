import Link from "next/link";
import { cacheLife } from "next/cache";
import { BrandLink } from "./brand";
import { Container } from "./section-heading";
import { SECTION_LINKS } from "./site-nav";

/** The year is read inside a cache scope so the footer stays prerenderable (Cache Components). */
async function CurrentYear() {
  "use cache";
  cacheLife("days");
  return <>{new Date().getFullYear()}</>;
}

export function SiteFooter() {
  return (
    <footer className="border-t border-slate-200 bg-slate-50/70">
      <Container className="grid gap-10 py-14 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="max-w-sm">
          <BrandLink />
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            Certificate management, issuance and verification for organisations that train and certify people. Not a
            learning platform: CertifyHub takes over where training ends.
          </p>
        </div>

        <nav aria-label="Product">
          <h2 className="text-sm font-semibold text-slate-900">Product</h2>
          <ul className="mt-4 grid gap-2.5 text-sm">
            {SECTION_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href} className="text-muted-foreground hover:text-foreground">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Account">
          <h2 className="text-sm font-semibold text-slate-900">Account</h2>
          <ul className="mt-4 grid gap-2.5 text-sm">
            <li>
              <Link href="/login" className="text-muted-foreground hover:text-foreground">
                Sign in
              </Link>
            </li>
          </ul>
        </nav>
      </Container>

      <div className="border-t border-slate-200">
        <Container className="py-6 text-sm text-muted-foreground">
          © <CurrentYear /> CertifyHub. All rights reserved.
        </Container>
      </div>
    </footer>
  );
}
