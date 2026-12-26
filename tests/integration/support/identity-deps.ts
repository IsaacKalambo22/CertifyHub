import { db } from "@/infrastructure/database/client";
import type { EmailMessage, Mailer, SendResult } from "@/infrastructure/email";
import { PostgresRateLimiter } from "@/infrastructure/rate-limit";
import { identityStore, type IdentityDeps } from "@/modules/identity/server";

/** Captures messages instead of sending them; can be switched to fail. */
export class RecordingMailer implements Mailer {
  readonly sent: EmailMessage[] = [];
  fail = false;

  async send(message: EmailMessage): Promise<SendResult> {
    if (this.fail) return { ok: false, reason: "delivery_failed" };
    this.sent.push(message);
    return { ok: true };
  }

  last(to: string): EmailMessage | undefined {
    return this.sent.findLast((m) => m.to === to);
  }

  /** The 6-digit code in the latest email to `to`. */
  codeFor(to: string): string {
    const match = this.last(to)?.text.match(/Your code: (\d{6})\b/);
    if (!match) throw new Error(`No code in the latest email to ${to}`);
    return match[1];
  }

  /** The raw token from the link in the latest email to `to`. */
  tokenFor(to: string): string {
    const match = this.last(to)?.text.match(/[?&]token=([A-Za-z0-9_-]{43})/);
    if (!match) throw new Error(`No token link in the latest email to ${to}`);
    return match[1];
  }
}

export function testIdentityDeps(overrides: Partial<IdentityDeps> = {}) {
  const mailer = new RecordingMailer();
  let now: Date | null = null;
  const deps: IdentityDeps = {
    store: identityStore,
    mailer,
    limiter: new PostgresRateLimiter(db, { cleanupProbability: 0 }),
    appUrl: "http://localhost:3000",
    now: () => now ?? new Date(),
    ...overrides,
  };
  return {
    deps,
    mailer,
    /** Freezes the clock used by the use cases (null: real time). */
    setNow(value: Date | null) {
      now = value;
    },
  };
}

/** A documentation-range IP unique enough to keep per-IP buckets apart between tests. */
export const testIp = () => `203.0.113.${Math.floor(Math.random() * 254) + 1}`;
