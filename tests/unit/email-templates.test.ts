import { describe, expect, it } from "vitest";
import {
  emailVerificationEmail,
  existingAccountNoticeEmail,
  invitationEmail,
  passwordChangedNoticeEmail,
  passwordResetEmail,
} from "@/infrastructure/email/templates";

const url = "https://certifyhub.example/reset-password/open?token=abc_DEF-123";

describe("email templates", () => {
  const all = [
    invitationEmail({ to: "a@x.test", firstName: "Ann", organisationName: "Org", url, expiresInHours: 72 }),
    passwordResetEmail({ to: "a@x.test", firstName: "Ann", url, expiresInMinutes: 30 }),
    passwordChangedNoticeEmail({ to: "a@x.test", firstName: "Ann", resetUrl: url }),
    existingAccountNoticeEmail({ to: "a@x.test", firstName: "Ann", signInUrl: url }),
  ];

  it("puts the action link in both the text and HTML parts", () => {
    for (const m of all) {
      expect(m.text).toContain(url);
      expect(m.html).toContain(`href="${url}"`);
      expect(m.subject.length).toBeGreaterThan(0);
    }
  });

  it("loads no remote resources", () => {
    for (const m of all) {
      expect(m.html).not.toMatch(/<img|<link|<script|url\(|@import/i);
    }
  });

  it("escapes user-supplied values in HTML", () => {
    const m = invitationEmail({
      to: "a@x.test",
      firstName: "<script>alert(1)</script>",
      organisationName: 'Org "&" Co',
      url,
      expiresInHours: 72,
    });
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.html).toContain("Org &quot;&amp;&quot; Co");
  });

  it("keeps user-supplied values on one line (no header or line injection)", () => {
    const m = invitationEmail({
      to: "a@x.test",
      firstName: "Ann",
      organisationName: "Org\r\nBcc: victim@x.test",
      url,
      expiresInHours: 72,
    });
    expect(m.subject).not.toMatch(/[\r\n]/);
  });

  it("states expiry truthfully", () => {
    expect(all[1].text).toContain("30 minutes");
  });

  it("sends the verification code with no link to click, and not in the subject", () => {
    const m = emailVerificationEmail({ to: "a@x.test", firstName: "<b>Ann</b>", code: "012345", expiresInMinutes: 15 });
    expect(m.text).toContain("Your code: 012345");
    expect(m.text).toContain("15 minutes");
    expect(m.html).toContain("012345");
    expect(m.html).not.toContain("<b>");
    expect(m.text + m.html).not.toMatch(/https?:|href/);
    expect(m.subject).not.toContain("012345");
  });
});
