import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Container } from "./section-heading";

export function FinalCta() {
  return (
    <section aria-labelledby="cta-title" className="pb-20 sm:pb-28">
      <Container>
        <div className="relative isolate overflow-hidden rounded-3xl bg-primary px-6 py-14 text-center shadow-xl shadow-primary/20 sm:px-12 sm:py-20">
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-[radial-gradient(60%_80%_at_50%_0%,oklch(0.55_0.15_262/0.55),transparent_70%)]"
          />
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-[linear-gradient(to_right,white_1px,transparent_1px),linear-gradient(to_bottom,white_1px,transparent_1px)] mask-[radial-gradient(60%_70%_at_50%_100%,black,transparent)] bg-size-[44px_44px] opacity-[0.06]"
          />
          <h2 id="cta-title" className="mx-auto max-w-2xl text-3xl font-semibold tracking-tight text-balance text-white sm:text-4xl">
            Bring your certification process into one trusted place.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-lg leading-relaxed text-pretty text-blue-100">
            See how CertifyHub moves every participant from results to a certificate anyone can verify. Existing users
            can sign in today; account registration is on the way.
          </p>
          <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild className="h-11 bg-white px-5 text-[15px] text-primary hover:bg-blue-50">
              <a href="#how-it-works">
                See how it works
                <ArrowRight data-icon="inline-end" aria-hidden />
              </a>
            </Button>
            <Button
              asChild
              variant="outline"
              className="h-11 border-white/30 bg-white/5 px-5 text-[15px] text-white hover:bg-white/15 hover:text-white"
            >
              <Link href="/login">Sign in</Link>
            </Button>
          </div>
        </div>
      </Container>
    </section>
  );
}
