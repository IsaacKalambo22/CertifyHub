import { Suspense } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { UserMenu } from "@/components/layouts/user-menu";
import { requireActorForPage } from "@/lib/auth/dal";

const TABS = [
  { href: "/account", label: "Profile" },
  { href: "/account/security", label: "Security" },
] as const;

/** Account settings, shared by staff and participants. Each page checks access itself. */
export default function AccountLayout({ children }: LayoutProps<"/account">) {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex h-14 items-center justify-between border-b px-4">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold text-primary">
          <ShieldCheck className="size-5" aria-hidden />
          CertifyHub
        </Link>
        <Suspense fallback={<div className="h-8 w-40" />}>
          <HeaderUser />
        </Suspense>
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 p-6">
        <div className="space-y-4">
          <h1 className="text-2xl font-semibold tracking-tight">Your account</h1>
          <nav aria-label="Account" className="flex gap-1 border-b">
            {TABS.map((tab) => (
              <Link key={tab.href} href={tab.href} className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground">
                {tab.label}
              </Link>
            ))}
          </nav>
        </div>
        {children}
      </main>
    </div>
  );
}

async function HeaderUser() {
  const actor = await requireActorForPage();
  return <UserMenu actor={actor} />;
}
