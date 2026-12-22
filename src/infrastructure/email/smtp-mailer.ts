import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import type { EmailMessage, Mailer, SendResult } from "./types";

/** A connection URL, or a host with optional credentials. */
export type SmtpServer = string | { host: string; port?: number; user?: string; password?: string };

type Options = {
  server: SmtpServer;
  from: string;
  /** Socket/greeting timeouts in ms, so a dead server can't hang a request. */
  timeoutMs?: number;
};

const isLocal = (host: string) => host === "localhost" || host === "127.0.0.1";

/** Port 465 is TLS from the start. Elsewhere the connection must upgrade (STARTTLS) before credentials or mail are sent. */
export function transportFor(server: SmtpServer) {
  if (typeof server === "string") return { url: server };
  const port = server.port ?? 587;
  return {
    host: server.host,
    port,
    secure: port === 465,
    requireTLS: port !== 465 && !isLocal(server.host),
    ...(server.user && server.password ? { auth: { user: server.user, pass: server.password } } : {}),
  };
}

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
      ...transportFor(options.server),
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

/** Used when no SMTP server or EMAIL_FROM is set: every send fails, truthfully. */
export class UnconfiguredMailer implements Mailer {
  async send(message: EmailMessage): Promise<SendResult> {
    console.error(`[email] not configured: template=${message.template} was not sent`);
    return { ok: false, reason: "not_configured" };
  }
}
