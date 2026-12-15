"use client";

import { useActionState, useRef, useState } from "react";
import { AlertCircle, Loader2, MailCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { confirmEmailCodeAction, resendVerificationAction, type VerificationState } from "@/lib/auth/actions/verification";

const LENGTH = 6;
const digitsOnly = (text: string) => text.replace(/\D/g, "");

/** Six boxes backed by one input, so typing, pasting and phone autofill all work. Submits once complete. */
export function VerifyCodeForm({ initial }: { initial?: VerificationState }) {
  const form = useRef<HTMLFormElement>(null);
  const [code, setCode] = useState("");
  // One message area: whichever form answered last.
  const [message, setMessage] = useState<VerificationState>(initial ?? {});

  const [, confirm, confirming] = useActionState<VerificationState, FormData>(async (prev, formData) => {
    const next = await confirmEmailCodeAction(prev, formData);
    setMessage(next);
    setCode("");
    return next;
  }, {});
  const [, resend, resending] = useActionState<VerificationState, FormData>(async () => {
    const next = await resendVerificationAction();
    setMessage(next);
    setCode("");
    return next;
  }, {});
  const busy = confirming || resending;
  const failed = message.tone === "error";

  return (
    <div className="grid gap-6">
      {message.message && (
        <Alert variant={failed ? "destructive" : "default"} role={failed ? "alert" : "status"}>
          {failed ? <AlertCircle aria-hidden /> : <MailCheck aria-hidden />}
          <AlertDescription>{message.message}</AlertDescription>
        </Alert>
      )}
      <form ref={form} action={confirm} className="grid gap-6">
        <div className="grid justify-items-center gap-3">
          <Label htmlFor="code">Verification code</Label>
          <InputOTP
            id="code"
            name="code"
            maxLength={LENGTH}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            value={code}
            onChange={(value) => setCode(digitsOnly(value))}
            pasteTransformer={digitsOnly}
            onComplete={() => form.current?.requestSubmit()}
            readOnly={busy}
            aria-describedby="code-hint"
          >
            <InputOTPGroup>
              {Array.from({ length: LENGTH }, (_, index) => (
                <InputOTPSlot key={index} index={index} className="h-12 w-9 text-lg font-medium sm:h-14 sm:w-12 sm:text-xl" />
              ))}
            </InputOTPGroup>
          </InputOTP>
          <p id="code-hint" className="text-sm text-muted-foreground">
            Type or paste the 6-digit code.
          </p>
        </div>
        <Button type="submit" disabled={busy || code.length < LENGTH} className="w-full">
          {confirming && <Loader2 className="animate-spin" aria-hidden />}
          Verify email
        </Button>
      </form>
      <form action={resend} className="flex flex-wrap items-center justify-center gap-x-1 text-sm text-muted-foreground">
        Didn’t get it?
        <Button type="submit" variant="link" disabled={busy} className="h-auto p-0">
          {resending && <Loader2 className="animate-spin" aria-hidden />}
          Send a new code
        </Button>
      </form>
    </div>
  );
}
