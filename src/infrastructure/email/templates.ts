import type { EmailMessage } from "./types";

/*
 * Transactional email templates. Plain text plus minimal inline-styled HTML:
 * no images, fonts, tracking pixels or other remote resources. Every
 * interpolated value is HTML-escaped. Links carry a one-time token, so the
 * body must never be logged.
 */

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Removes CR/LF, so a user-supplied name can't inject headers or extra lines. */
const singleLine = (value: string) => value.replace(/[\r\n]+/g, " ").trim();

function layout(paragraphs: string[], action: { label: string; url: string }, footer: string): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px">${escapeHtml(p)}</p>`).join("");
  const url = escapeHtml(action.url);
  return `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#111827;font-size:15px;line-height:1.5">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:32px">
<p style="margin:0 0 24px;font-weight:bold;font-size:18px">CertifyHub</p>
${body}
<p style="margin:24px 0"><a href="${url}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px">${escapeHtml(action.label)}</a></p>
<p style="margin:0 0 16px;font-size:13px;color:#4b5563">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all">${url}</span></p>
<p style="margin:24px 0 0;font-size:13px;color:#4b5563">${escapeHtml(footer)}</p>
</div></body></html>`;
}

function text(paragraphs: string[], action: { label: string; url: string }, footer: string): string {
  return [...paragraphs, `${action.label}: ${action.url}`, footer].join("\n\n");
}

function build(
  template: EmailMessage["template"],
  to: string,
  subject: string,
  paragraphs: string[],
  action: { label: string; url: string },
  footer: string,
): EmailMessage {
  return { template, to, subject, text: text(paragraphs, action, footer), html: layout(paragraphs, action, footer) };
}

const hours = (n: number) => (n === 1 ? "1 hour" : `${n} hours`);

export function emailVerificationEmail(input: { to: string; firstName: string; url: string; expiresInHours: number }) {
  return build(
    "email_verification",
    input.to,
    "Confirm your email address",
    [`Hello ${singleLine(input.firstName)},`, `Confirm your email address to finish setting up your CertifyHub account. This link expires in ${hours(input.expiresInHours)} and can be used once.`],
    { label: "Confirm email address", url: input.url },
    "If you did not create a CertifyHub account, you can ignore this email.",
  );
}

export function invitationEmail(input: {
  to: string;
  firstName: string;
  organisationName: string;
  url: string;
  expiresInHours: number;
}) {
  const org = singleLine(input.organisationName);
  return build(
    "invitation",
    input.to,
    `You have been invited to ${org} on CertifyHub`,
    [`Hello ${singleLine(input.firstName)},`, `You have been invited to join ${org} on CertifyHub. Accept the invitation to set your password. This link expires in ${hours(input.expiresInHours)} and can be used once.`],
    { label: "Accept invitation", url: input.url },
    "If you were not expecting this invitation, you can ignore this email.",
  );
}

const minutes = (n: number) => (n === 1 ? "1 minute" : `${n} minutes`);

export function passwordResetEmail(input: { to: string; firstName: string; url: string; expiresInMinutes: number }) {
  return build(
    "password_reset",
    input.to,
    "Reset your CertifyHub password",
    [`Hello ${singleLine(input.firstName)},`, `We received a request to reset your password. This link expires in ${minutes(input.expiresInMinutes)} and can be used once. Resetting your password signs you out everywhere.`],
    { label: "Reset password", url: input.url },
    "If you did not ask to reset your password, you can ignore this email; your password has not changed.",
  );
}

/** Sent when someone tries to register an address that already has an account (no enumeration in the UI). */
export function existingAccountNoticeEmail(input: { to: string; firstName: string; signInUrl: string }) {
  return build(
    "existing_account_notice",
    input.to,
    "Someone tried to register with your email address",
    [`Hello ${singleLine(input.firstName)},`, "Someone tried to create a CertifyHub account with this email address, but you already have one. You can sign in, or reset your password from the sign-in page if you have forgotten it."],
    { label: "Sign in", url: input.signInUrl },
    "If this was not you, no action is needed; no new account was created.",
  );
}

/** Sent after a password change or reset, so an unexpected change is noticed. */
export function passwordChangedNoticeEmail(input: { to: string; firstName: string; resetUrl: string }) {
  return build(
    "password_changed_notice",
    input.to,
    "Your CertifyHub password was changed",
    [`Hello ${singleLine(input.firstName)},`, "The password for your CertifyHub account was just changed, and every session was signed out."],
    { label: "Reset your password", url: input.resetUrl },
    "If you made this change, no action is needed. If you did not, reset your password now and contact your administrator.",
  );
}
