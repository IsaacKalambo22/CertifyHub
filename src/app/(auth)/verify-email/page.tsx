import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { AuthShell } from "@/components/layouts/auth-shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/lib/auth/actions/session";
import { getCurrentActor } from "@/lib/auth/dal";
import { getVerificationSubject } from "@/lib/auth/verification-subject";
import { EMAIL_CODE_TTL_MINUTES } from "@/modules/identity";
import { VerifyCodeForm } from "./verify-code-form";

export const metadata: Metadata = {
  title: "Verify your email",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function VerifyEmailPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <AuthShell wide title="Verify your email">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-lg bg-muted" />}>
        <VerifyEmailContent searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function VerifyEmailContent({ searchParams }: { searchParams: SearchParams }) {
  // Reads the clock and the database for this request only (never part of a prerendered shell).
  await io();
  const current = await getVerificationSubject();

  if (!current) {
    if (await getCurrentActor()) return <Verified />;
    return (
      <div className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          To verify your email address, sign in with the account you created. You can then enter your code or request a
          new one.
        </p>
        <Button asChild className="w-full">
          <Link href="/login?callbackUrl=/verify-email">Sign in</Link>
        </Button>
      </div>
    );
  }

  // Set by registerAction. It only picks a fixed message; nothing is decided from it.
  const notSent = (await searchParams).notice === "not-sent";
  return (
    <div className="grid gap-6">
      {/* The wording must stay true for an address that already had an account: it gets an email without a code. */}
      <p className="text-center text-sm text-muted-foreground">
        {notSent ? "Your address: " : "We sent an email to "}
        <span className="font-medium wrap-anywhere text-foreground">{current.email}</span>.{" "}
        {!notSent && `Enter the code from it within ${EMAIL_CODE_TTL_MINUTES} minutes. If it has no code, follow the steps in the email.`}
      </p>
      <VerifyCodeForm
        initial={notSent ? { tone: "error", message: "We couldn’t send the email just now. Try “Send a new code” in a few minutes." } : undefined}
      />
      {current.actor ? (
        <form action={logoutAction}>
          <Button type="submit" variant="ghost" className="w-full">
            Sign out
          </Button>
        </form>
      ) : (
        <p className="text-center text-sm text-muted-foreground">
          Wrong address?{" "}
          <Link href="/register" className="font-medium text-primary underline-offset-4 hover:underline">
            Start again
          </Link>
        </p>
      )}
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
