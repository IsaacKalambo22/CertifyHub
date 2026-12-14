import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import type { EmailMessage, Mailer, SendResult } from "./types";

type Options = {
  smtpUrl: string;
  from: string;
  /** Socket/greeting timeouts in ms, so a dead server can't hang a request. */
  timeoutMs?: number;
};

/**
 * Sends through any SMTP server (Mailpit locally, a provider in production).
 * Called only after the database transaction that created the token has
 * committed. Logs the template and an error code, never the recipient,
 * body, link or SMTP reply.
 */
export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;

  constructor(private readonly options: Options) {
    const timeout = options.timeoutMs ?? 10_000;
    // Transport options (the second argument would be message defaults, not timeouts).
    this.transport = nodemailer.createTransport({
      url: options.smtpUrl,
      connectionTimeout: timeout,
      greetingTimeout: timeout,
      socketTimeout: timeout,
    });
  }

  async send(message: EmailMessage): Promise<SendResult> {
    try {
      await this.transport.sendMail({
        from: this.options.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      return { ok: true };
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String(error.code) : "UNKNOWN";
      console.error(`[email] delivery failed: template=${message.template} code=${code}`);
      return { ok: false, reason: "delivery_failed" };
    }
  }
}

/** Used when SMTP_URL / EMAIL_FROM are unset: every send fails, truthfully. */
export class UnconfiguredMailer implements Mailer {
  async send(message: EmailMessage): Promise<SendResult> {
    console.error(`[email] not configured: template=${message.template} was not sent`);
    return { ok: false, reason: "not_configured" };
  }
}
