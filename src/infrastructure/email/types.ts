export type EmailTemplateName =
  | "email_verification"
  | "invitation"
  | "password_reset"
  | "existing_account_notice"
  | "password_changed_notice";

export type EmailMessage = {
  template: EmailTemplateName;
  to: string;
  subject: string;
  text: string;
  html: string;
};

/**
 * Truthful delivery result. "delivered" means the SMTP server accepted the
 * message, nothing more. Failure reasons are deliberately coarse: SMTP
 * hosts, credentials and server replies never leave the mailer.
 */
export type SendResult = { ok: true } | { ok: false; reason: "not_configured" | "delivery_failed" };

export interface Mailer {
  send(message: EmailMessage): Promise<SendResult>;
}
