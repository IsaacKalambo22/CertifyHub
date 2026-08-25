import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { AlertCircle } from "lucide-react";
import { AuthShell } from "@/components/layouts/auth-shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { readTokenCookie, TOKEN_COOKIES } from "@/lib/auth/token-cookies";
import { identityDeps, previewInvitation } from "@/modules/identity/server";
import { AcceptInvitationForm } from "./accept-invitation-form";

export const metadata: Metadata = {
  title: "Accept your invitation",
  robots: { index: false, follow: false },
};

export default function AcceptInvitationPage() {
  return (
    <AuthShell wide title="Accept your invitation">
      <Suspense fallback={<div className="h-48 animate-pulse rounded-lg bg-muted" />}>
        <AcceptInvitationContent />
      </Suspense>
    </AuthShell>
  );
}

async function AcceptInvitationContent() {
  // Reads the clock and the database for this request only (never part of a prerendered shell).
  await io();
  const token = await readTokenCookie(TOKEN_COOKIES.invitation);
  const invitation = token ? await previewInvitation(identityDeps, token) : null;

  if (!invitation) return <InvalidInvitation />;

  return (
    <div className="grid gap-4">
      <p className="text-sm">
        Hello {invitation.firstName}, you have been invited to join{" "}
        <span className="font-medium">{invitation.organisationName}</span> on CertifyHub. Choose a password to activate
        your account.
      </p>
      <AcceptInvitationForm email={invitation.email} />
    </div>
  );
}

function InvalidInvitation() {
  return (
    <Alert variant="destructive" role="alert">
      <AlertCircle aria-hidden />
      <AlertDescription>
        This invitation link is invalid, has expired or was already used. Ask your administrator to send a new
        invitation.
      </AlertDescription>
    </Alert>
  );
}
