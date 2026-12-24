import "server-only";
import { env } from "@/config/env";
import { SmtpMailer, UnconfiguredMailer } from "./smtp-mailer";
import type { Mailer } from "./types";

export * from "./types";
export * from "./templates";
export { SmtpMailer, UnconfiguredMailer } from "./smtp-mailer";

const server = env.SMTP_HOST
  ? { host: env.SMTP_HOST, port: env.SMTP_PORT, user: env.SMTP_USER, password: env.SMTP_PASSWORD }
  : env.SMTP_URL;

/** The application's mailer. Callers send only after their transaction has committed. */
export const mailer: Mailer =
  server && env.EMAIL_FROM ? new SmtpMailer({ server, from: env.EMAIL_FROM }) : new UnconfiguredMailer();
