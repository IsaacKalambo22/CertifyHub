import type { EmailMessage } from "./types";

/*
 * Transactional email templates. Plain text plus minimal inline-styled HTML:
 * no images, fonts, tracking pixels or other remote resources. Every
 * interpolated value is HTML-escaped. Bodies carry one-time tokens and codes,
 * so they must never be logged.
 */

/** --primary from globals.css as hex: email clients support neither CSS variables nor oklch(). Keep them in step. */
const BRAND = "#1b3a76";

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Removes CR/LF, so a user-supplied name can't inject headers or extra lines. */
const singleLine = (value: string) => value.replace(/[\r\n]+/g, " ").trim();

/** The shared frame. `main` is trusted HTML built here, with its values already escaped. */
function frame(paragraphs: string[], main: string, footer: string): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px">${escapeHtml(p)}</p>`).join("");
  return `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#111827;font-size:15px;line-height:1.5">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:32px">
<p style="margin:0 0 24px;font-weight:bold;font-size:18px;color:${BRAND}">CertifyHub</p>
${body}
${main}
<p style="margin:24px 0 0;font-size:13px;color:#4b5563">${escapeHtml(footer)}</p>
</div></body></html>`;
}

function layout(paragraphs: string[], action: { label: string; url: string }, footer: string): string {
  const url = escapeHtml(action.url);
  return frame(
    paragraphs,
    `<p style="margin:24px 0"><a href="${url}" style="display:inline-block;background:${BRAND};color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-size:14px;font-weight:bold">${escapeHtml(action.label)}</a></p>
<p style="margin:0 0 16px;font-size:13px;color:#4b5563">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all">${url}</span></p>`,
    footer,
  );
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

/** The code is the only content to act on: no link, so nobody can verify an account they didn't create by clicking. */
export function emailVerificationEmail(input: { to: string; firstName: string; code: string; expiresInMinutes: number }): EmailMessage {
  const paragraphs = [
    `Hello ${singleLine(input.firstName)},`,
    `Enter this code on the CertifyHub page where you created your account. It expires in ${minutes(input.expiresInMinutes)} and can be used once.`,
  ];
  const footer =
    "Never share this code: CertifyHub will not ask you for it. If you did not create a CertifyHub account, someone may have typed your address by mistake. Ignore this email and the address stays unconfirmed.";
  return {
    template: "email_verification",
    to: input.to,
    subject: "Your CertifyHub verification code",
    text: [...paragraphs, `Your code: ${input.code}`, footer].join("\n\n"),
    html: frame(
      paragraphs,
      `<p style="margin:24px 0;padding:16px;background:#f3f4f6;border-radius:8px;text-align:center;font-family:Consolas,Menlo,monospace;font-size:32px;font-weight:bold;letter-spacing:8px">${escapeHtml(input.code)}</p>`,
      footer,
    ),
  };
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
    [`Hello ${singleLine(input.firstName)},`, "Someone tried to create a CertifyHub account with this email address, but you already have one. You can sign in with it; if its email address is not verified yet, you can then request a verification code. If you have forgotten the password, or did not create the account yourself, use \"Forgot password?\" on the sign-in page to set your own."],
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
