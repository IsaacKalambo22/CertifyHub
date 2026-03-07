import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { AlertCircle } from "lucide-react";
import { AuthShell } from "@/components/layouts/auth-shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { readTokenCookie, TOKEN_COOKIES } from "@/lib/auth/token-cookies";
import { identityDeps, previewPasswordReset } from "@/modules/identity/server";
import { ResetPasswordForm } from "./reset-password-form";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false, follow: false } };

export default function ResetPasswordPage() {
  return (
    <AuthShell wide title="Choose a new password">
      <Suspense fallback={<div className="h-48 animate-pulse rounded-lg bg-muted" />}>
        <ResetPasswordContent />
      </Suspense>
    </AuthShell>
  );
}

async function ResetPasswordContent() {
  // Reads the clock and the database for this request only (never part of a prerendered shell).
  await io();
  const token = await readTokenCookie(TOKEN_COOKIES.passwordReset);
  const reset = token ? await previewPasswordReset(identityDeps, token) : null;

  if (!reset) {
    return (
      <div className="grid gap-4">
        <Alert variant="destructive" role="alert">
          <AlertCircle aria-hidden />
          <AlertDescription>This reset link is invalid, has expired or was already used.</AlertDescription>
        </Alert>
        <Button asChild variant="outline" className="w-full">
          <Link href="/forgot-password">Request a new link</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">Choosing a new password signs you out on every device.</p>
      <ResetPasswordForm email={reset.email} />
    </div>
  );
}
