import { expect } from "@playwright/test";
import { BASE_URL, E2E_EMAIL_DOMAIN, MAILPIT_URL } from "./constants";

type Summary = { ID: string; Subject: string };

async function search(query: string): Promise<Summary[]> {
  const response = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(query)}`);
  if (!response.ok) throw new Error(`Mailpit answered ${response.status}`);
  return ((await response.json()) as { messages: Summary[] }).messages;
}

/** Messages to an address, newest first. */
export const messagesTo = (email: string) => search(`to:"${email}"`);

/** Waits until `count` messages have arrived and returns the newest one's subject, text, link and code. */
export async function waitForEmail(email: string, count = 1): Promise<{ subject: string; text: string; link: string; code: string }> {
  await expect.poll(async () => (await messagesTo(email)).length, { message: `${count} email(s) to ${email}` }).toBe(count);
  const [latest] = await messagesTo(email);
  const message = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${latest.ID}`)).json()) as { Text: string };
  const link = message.Text.match(new RegExp(`${BASE_URL}\\S+`))?.[0];
  const code = message.Text.match(/Your code: (\d{6})\b/)?.[1];
  if (!link && !code) throw new Error(`No link or code in "${latest.Subject}"`);
  return { subject: latest.Subject, text: message.Text, link: link ?? "", code: code ?? "" };
}

/** Deletes only the browser tests' messages. */
export async function removeE2eEmail(): Promise<void> {
  const response = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${E2E_EMAIL_DOMAIN}`)}`, { method: "DELETE" });
  if (!response.ok) throw new Error(`Mailpit answered ${response.status}`);
}
