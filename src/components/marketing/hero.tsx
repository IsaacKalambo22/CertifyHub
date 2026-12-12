import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProductPreview } from "./product-preview";
import { Container } from "./section-heading";

const PRINCIPLES = ["Approval before every issuance", "Unique verification link and QR code", "Complete issuance history"];

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-hidden">
      {/* Soft backdrop: a faint grid fading out beneath a light blue glow */}
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[radial-gradient(60%_55%_at_50%_0%,var(--color-blue-100),transparent_75%)]"
      />
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[linear-gradient(to_right,var(--color-slate-200)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-slate-200)_1px,transparent_1px)] mask-[radial-gradient(70%_60%_at_50%_0%,black,transparent)] bg-size-[56px_56px] opacity-50"
      />

      <Container className="grid items-center gap-16 pt-16 pb-24 sm:pt-24 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-12 lg:pt-28 lg:pb-32">
        <div className="max-w-xl">
          <p className="inline-flex items-center gap-2 rounded-full border border-primary/15 bg-white/80 px-3 py-1 text-[13px] font-medium text-primary shadow-sm">
            <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
            Certificate management &amp; verification
          </p>
          <h1
            id="hero-title"
            className="mt-6 text-4xl font-semibold tracking-tight text-balance text-slate-950 sm:text-5xl lg:text-[3.5rem] lg:leading-[1.05]"
          >
            Every achievement deserves to be <span className="text-primary">verified</span>.
          </h1>
          <p className="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
            Manage digital certificates from participant records and results to secure issuance and instant
            verification, all in one place. CertifyHub takes over once training is done: it records outcomes and
            issues credentials anyone can check.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button asChild className="h-11 px-5 text-[15px] shadow-md shadow-primary/20">
              <a href="#features">
                Explore the platform
                <ArrowRight data-icon="inline-end" aria-hidden />
              </a>
            </Button>
            <Button asChild variant="outline" className="h-11 bg-white px-5 text-[15px]">
              <Link href="/login">Sign in</Link>
            </Button>
          </div>

          <ul className="mt-10 grid gap-2.5 text-sm text-slate-600">
            {PRINCIPLES.map((p) => (
              <li key={p} className="flex items-center gap-2.5">
                <span className="flex size-5 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Check className="size-3" strokeWidth={3} aria-hidden />
                </span>
                {p}
              </li>
            ))}
          </ul>
        </div>

        <ProductPreview />
      </Container>
    </section>
  );
}
