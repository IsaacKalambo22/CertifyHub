import { describe, expect, it } from "vitest";
import { mailer, UnconfiguredMailer } from "@/infrastructure/email";
import { transportFor } from "@/infrastructure/email/smtp-mailer";

describe("SMTP settings", () => {
  it("requires encryption before sending credentials to a remote server", () => {
    expect(transportFor({ host: "mail.example.org", user: "u", password: "p" })).toEqual({
      host: "mail.example.org", port: 587, secure: false, requireTLS: true, auth: { user: "u", pass: "p" },
    });
    expect(transportFor({ host: "mail.example.org", port: 465 })).toEqual({ host: "mail.example.org", port: 465, secure: true, requireTLS: false });
    expect(transportFor({ host: "localhost", port: 1025 })).toMatchObject({ requireTLS: false });
    expect(transportFor("smtp://localhost:1025")).toEqual({ url: "smtp://localhost:1025" });
  });

  it("never uses the real mail server from .env in tests", () => {
    expect(process.env.SMTP_HOST).toBe("");
    const server = mailer instanceof UnconfiguredMailer ? "none" : (mailer as unknown as { options: { server: unknown } }).options.server;
    expect(["none", "smtp://localhost:1025"]).toContain(server);
  });
});
