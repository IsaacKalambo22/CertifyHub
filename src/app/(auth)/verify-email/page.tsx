import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import Link from "next/link";
import { AlertCircle, MailCheck } from "lucide-react";
import { AuthShell } from "@/components/layouts/auth-shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/lib/auth/actions/session";
import { getCurrentActor } from "@/lib/auth/dal";
import { readTokenCookie, TOKEN_COOKIES } from "@/lib/auth/token-cookies";
import { EMAIL_VERIFICATION_TTL_HOURS } from "@/modules/identity";
import { ConfirmEmailForm } from "./confirm-email-form";
import { ResendVerificationForm } from "./resend-verification-form";

export const metadata: Metadata = {
  title: "Verify your email",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function VerifyEmailPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <AuthShell wide title="Verify your email">
      <Suspense fallback={<div className="h-24 animate-pulse rounded-lg bg-muted" />}>
        <VerifyEmailContent searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function VerifyEmailContent({ searchParams }: { searchParams: SearchParams }) {
  // Reads the clock and the database for this request only (never part of a prerendered shell).
  await io();
  // A link from the email was just opened: confirm it with an explicit POST.
  if (await readTokenCookie(TOKEN_COOKIES.emailVerification)) return <ConfirmEmailForm />;

  // Set by confirmEmailAction. It only picks a fixed message; nothing is decided from it.
  const { result } = await searchParams;
  if (result === "invalid") return <InvalidLink />;

  const actor = await getCurrentActor();

  if (actor?.emailVerified || (!actor && result === "verified")) return <Verified />;

  if (!actor) {
    return (
      <div className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          Open the link in the verification email we sent you. To get a new link, sign in and request one here.
        </p>
        <Button asChild className="w-full">
          <Link href="/login?callbackUrl=/verify-email">Sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <p className="text-sm">
        We sent a verification link to <span className="font-medium">{actor.email}</span>. Open it to finish setting up
        your account. Links expire after {EMAIL_VERIFICATION_TTL_HOURS} hours and only the newest one works.
      </p>
      <ResendVerificationForm />
      <form action={logoutAction}>
        <Button type="submit" variant="ghost" className="w-full">
          Sign out
        </Button>
      </form>
    </div>
  );
}

function Verified() {
  return (
    <div className="grid gap-4">
      <Alert role="status">
        <MailCheck aria-hidden />
        <AlertDescription>Your email address is verified.</AlertDescription>
      </Alert>
      <Button asChild className="w-full">
        <Link href="/dashboard">Continue</Link>
      </Button>
    </div>
  );
}

function InvalidLink() {
  return (
    <div className="grid gap-4">
      <Alert variant="destructive" role="alert">
        <AlertCircle aria-hidden />
        <AlertDescription>
          This verification link is invalid, has expired or was already used. Sign in to request a new one.
        </AlertDescription>
      </Alert>
      <Button asChild variant="outline" className="w-full">
        <Link href="/verify-email">Request a new link</Link>
      </Button>
    </div>
  );
}
