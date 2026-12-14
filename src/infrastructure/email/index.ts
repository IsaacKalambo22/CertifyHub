import "server-only";
import { env } from "@/config/env";
import { SmtpMailer, UnconfiguredMailer } from "./smtp-mailer";
import type { Mailer } from "./types";

export * from "./types";
export * from "./templates";
export { SmtpMailer, UnconfiguredMailer } from "./smtp-mailer";

/** The application's mailer. Callers send only after their transaction has committed. */
export const mailer: Mailer =
  env.SMTP_URL && env.EMAIL_FROM
    ? new SmtpMailer({ smtpUrl: env.SMTP_URL, from: env.EMAIL_FROM })
    : new UnconfiguredMailer();
