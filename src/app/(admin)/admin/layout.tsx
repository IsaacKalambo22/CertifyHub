import { Suspense } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { ADMIN_NAV } from "@/components/layouts/admin-nav";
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
        <nav aria-label="Administration" className="p-2">
          <Suspense fallback={null}>
            <AdminNavLinks />
          </Suspense>
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-end border-b px-4">
          <Suspense fallback={<div className="h-8 w-40" />}>
            <HeaderUser />
          </Suspense>
        </header>
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}

async function AdminNavLinks() {
  const actor = await requireActorForPage();
  const items = ADMIN_NAV.filter((i) => !i.permission || actor.permissions.has(i.permission));
  return (
    <ul className="grid gap-0.5">
      {items.map((item) => (
        <li key={item.href}>
          <Link
            href={item.href}
            className="block rounded-md px-3 py-2 text-sm text-sidebar-foreground hover:bg-sidebar-accent"
          >
            {item.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

async function HeaderUser() {
  const actor = await requireActorForPage();
  return <UserMenu actor={actor} />;
}
