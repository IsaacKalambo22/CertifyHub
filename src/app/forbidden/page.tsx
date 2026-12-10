import Link from "next/link";
import { Button } from "@/components/ui/button";

export const metadata = { title: "No access", robots: { index: false } };

export default function ForbiddenPage() {
  return (
    <main className="mx-auto flex max-w-md flex-1 flex-col justify-center gap-4 px-6 py-24 text-center">
      <h1 className="text-2xl font-semibold">You don&apos;t have access to this page</h1>
      <p className="text-muted-foreground">
        Ask an administrator if you need this permission.
      </p>
      <div>
        <Button asChild variant="outline">
          <Link href="/dashboard">Back to dashboard</Link>
        </Button>
      </div>
    </main>
  );
}
