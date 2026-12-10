import { Suspense } from "react";
import { ShieldCheck } from "lucide-react";
import { UserMenu } from "@/components/layouts/user-menu";
import { requireActorForPage } from "@/lib/auth/dal";

export default function PortalLayout({ children }: LayoutProps<"/portal">) {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex h-14 items-center justify-between border-b px-4">
        <div className="flex items-center gap-2 font-semibold text-primary">
          <ShieldCheck className="size-5" aria-hidden />
          CertifyHub
        </div>
        <Suspense fallback={<div className="h-8 w-40" />}>
          <HeaderUser />
        </Suspense>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 p-6">{children}</main>
    </div>
  );
}

async function HeaderUser() {
  const actor = await requireActorForPage();
  return <UserMenu actor={actor} />;
}
