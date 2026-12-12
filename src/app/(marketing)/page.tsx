import type { Metadata } from "next";
import { Audiences } from "@/components/marketing/audiences";
import { Faq } from "@/components/marketing/faq";
import { Features } from "@/components/marketing/features";
import { FinalCta } from "@/components/marketing/final-cta";
import { Hero } from "@/components/marketing/hero";
import { HowItWorks } from "@/components/marketing/how-it-works";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { ValueProposition } from "@/components/marketing/value-proposition";
import { VerificationShowcase } from "@/components/marketing/verification-showcase";

const TITLE = "CertifyHub — Digital Certificate Management & Verification";
const DESCRIPTION =
  "Manage participant records, results, certificate approval and issuance in one place, and let anyone verify a certificate instantly by link or QR code.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  robots: { index: true, follow: true },
  openGraph: { type: "website", siteName: "CertifyHub", title: TITLE, description: DESCRIPTION },
  twitter: { card: "summary", title: TITLE, description: DESCRIPTION },
};

export default function HomePage() {
  return (
    <>
      <a
        href="#main"
        className="sr-only z-100 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main" className="flex-1">
        <Hero />
        <ValueProposition />
        <Features />
        <HowItWorks />
        <VerificationShowcase />
        <Audiences />
        <Faq />
        <FinalCta />
      </main>
      <SiteFooter />
    </>
  );
}
