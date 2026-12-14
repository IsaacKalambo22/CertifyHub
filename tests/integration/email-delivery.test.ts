import { afterAll, describe, expect, it, vi } from "vitest";
import { SmtpMailer, UnconfiguredMailer, invitationEmail } from "@/infrastructure/email";
import { fixtureEmail } from "./support/fixtures";

// Local docker compose and CI both run Mailpit (SMTP 1025, HTTP API 8025).
const SMTP_URL = process.env.TEST_SMTP_URL ?? "smtp://localhost:1025";
const MAILPIT_API = process.env.TEST_MAILPIT_API_URL ?? "http://localhost:8025";
const FROM = "CertifyHub Tests <no-reply@it.certifyhub.test>";

type MailpitSummary = { ID: string; Subject: string; To: { Address: string }[] };

const sentIds: string[] = [];
afterAll(async () => {
  if (sentIds.length) {
    await fetch(`${MAILPIT_API}/api/v1/messages`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ IDs: sentIds }),
    });
  }
});

async function findMessage(to: string): Promise<MailpitSummary | undefined> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const res = await fetch(`${MAILPIT_API}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const { messages } = (await res.json()) as { messages: MailpitSummary[] };
    if (messages.length) return messages[0];
    await new Promise((r) => setTimeout(r, 100));
  }
  return undefined;
}

const message = (to: string) =>
  invitationEmail({ to, firstName: "Ada", organisationName: "Integration Org", url: "https://example.test/invite?token=t", expiresInHours: 72 });

describe("SmtpMailer", () => {
  it("delivers a message the SMTP server accepts", async () => {
    const to = fixtureEmail("mail");
    const result = await new SmtpMailer({ smtpUrl: SMTP_URL, from: FROM }).send(message(to));
    expect(result).toEqual({ ok: true });

    const found = await findMessage(to);
    expect(found).toBeDefined();
    sentIds.push(found!.ID);
    expect(found!.Subject).toBe("You have been invited to Integration Org on CertifyHub");

    const full = (await (await fetch(`${MAILPIT_API}/api/v1/message/${found!.ID}`)).json()) as { Text: string; HTML: string };
    expect(full.Text).toContain("https://example.test/invite?token=t");
    expect(full.HTML).toContain('href="https://example.test/invite?token=t"');
  });

  it("reports failure truthfully, without leaking SMTP details, recipient or body", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const to = fixtureEmail("unreachable");
    const result = await new SmtpMailer({ smtpUrl: "smtp://user:hunter2@127.0.0.1:1", from: FROM, timeoutMs: 2000 }).send(message(to));

    expect(result).toEqual({ ok: false, reason: "delivery_failed" });
    const logged = errors.mock.calls.flat().join(" ");
    expect(logged).toContain("template=invitation");
    for (const secret of ["hunter2", "127.0.0.1", to, "token=t"]) expect(logged).not.toContain(secret);
    errors.mockRestore();
  });

  it("fails as 'not configured' when SMTP is not set up", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await new UnconfiguredMailer().send(message(fixtureEmail("none")))).toEqual({ ok: false, reason: "not_configured" });
    errors.mockRestore();
  });
});
