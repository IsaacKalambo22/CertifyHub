import { Suspense } from "react";
import { ShieldCheck } from "lucide-react";
import { ADMIN_NAV } from "@/components/layouts/admin-nav";
import { AdminMobileNav, AdminNavLinks } from "@/components/layouts/admin-nav-links";
import { UserMenu } from "@/components/layouts/user-menu";
import { requireActorForPage } from "@/lib/auth/dal";

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex min-h-svh">
      <aside className="hidden w-60 shrink-0 border-r bg-sidebar md:block">
        <div className="flex h-14 items-center gap-2 border-b px-4 font-semibold text-primary">
          <ShieldCheck className="size-5" aria-hidden />
          CertifyHub
        </div>
        <nav aria-label="Administration" className="p-3">
          <Suspense fallback={null}>
            <SidebarLinks />
          </Suspense>
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative flex h-14 items-center justify-between gap-3 border-b px-4 md:justify-end">
          <div className="flex items-center gap-2 font-semibold text-primary md:hidden">
            <Suspense fallback={<div className="size-10" />}>
              <MobileMenu />
            </Suspense>
            <ShieldCheck className="size-5" aria-hidden />
            <span className="sr-only sm:not-sr-only">CertifyHub</span>
          </div>
          <Suspense fallback={<div className="h-8 w-40" />}>
            <HeaderUser />
          </Suspense>
        </header>
        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}

/** Which items the actor sees. Icons can't cross to the client, so only the paths do. */
async function allowedPaths() {
  const actor = await requireActorForPage();
  return ADMIN_NAV.filter((i) => (!i.permission || actor.permissions.has(i.permission)) && (!i.when || i.when(actor.permissions))).map((i) => i.href);
}

async function SidebarLinks() {
  return <AdminNavLinks allowed={await allowedPaths()} />;
}

async function MobileMenu() {
  return <AdminMobileNav allowed={await allowedPaths()} />;
}

async function HeaderUser() {
  const actor = await requireActorForPage();
  return <UserMenu actor={actor} />;
}
