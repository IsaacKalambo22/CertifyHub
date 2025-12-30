import Link from "next/link";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-md flex-1 flex-col justify-center gap-4 px-6 py-24 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="text-muted-foreground">This page doesn&apos;t exist, or it has been removed.</p>
      <div>
        <Button asChild variant="outline">
          <Link href="/">Go to the homepage</Link>
        </Button>
      </div>
    </main>
  );
}
