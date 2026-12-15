import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const sans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "CertifyHub", template: "%s · CertifyHub" },
  description: "Certificate management, issuance and verification.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      // Browser extensions (Grammarly, Scribe…) add attributes to these two tags before React loads.
      suppressHydrationWarning
      data-scroll-behavior="smooth"
      lang="en"
      className={`${sans.variable} ${mono.variable} h-full scroll-pt-20 antialiased motion-safe:scroll-smooth`}
    >
      <body suppressHydrationWarning className="flex min-h-full flex-col bg-background text-foreground">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
