import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function LandingPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-8 px-6 py-24">
      <div className="flex items-center gap-2 text-primary">
        <ShieldCheck className="size-6" aria-hidden />
        <span className="text-lg font-semibold">CertifyHub</span>
      </div>
      <div className="space-y-4">
        <h1 className="text-4xl font-semibold tracking-tight text-balance">
          Certificates you can issue with confidence and anyone can verify.
        </h1>
        <p className="text-lg text-muted-foreground text-pretty">
          Manage participants, programmes and results, approve issuance, and publish
          digital certificates with public verification.
        </p>
      </div>
      <div className="flex gap-3">
        <Button asChild size="lg">
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    </main>
  );
}
