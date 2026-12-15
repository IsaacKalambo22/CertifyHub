import type { AuditAction, RecentActivity } from "@/modules/audit";

type Names = { actor: string; subject: string; self: boolean; role: string };

/** What happened, in words. Typed by AuditAction, so a new event can't be forgotten here. */
const SENTENCES: Record<AuditAction, (n: Names) => string> = {
  "user.registered": (n) => `${n.subject} created an account`,
  "user.signed_in": (n) => `${n.subject} signed in`,
  "user.sign_in_failed": (n) => `A sign-in for ${n.subject} failed`,
  "user.email_verified": (n) => `${n.subject} verified their email address`,
  "user.profile_updated": (n) => `${n.subject} updated their profile`,
  "user.status_changed": (n) => `${n.actor} changed the account status of ${n.subject}`,
  "user.password_changed": (n) => `${n.subject} changed their password`,
  "user.password_reset": (n) => `${n.subject} reset their password`,
  "user.password_reset_requested": (n) => `A password reset was requested for ${n.subject}`,
  "user.sessions_revoked": (n) => `${n.subject} was signed out on every device`,
  "user.role_assigned": (n) => (n.self ? `${n.subject} received the ${n.role} role` : `${n.actor} gave ${n.subject} the ${n.role} role`),
  "user.role_revoked": (n) => `${n.actor} removed the ${n.role} role from ${n.subject}`,
  "invitation.created": (n) => `${n.actor} invited ${n.subject}`,
  "invitation.resent": (n) => `${n.actor} sent ${n.subject} a new invitation`,
  "invitation.revoked": (n) => `${n.actor} revoked the invitation of ${n.subject}`,
  "invitation.accepted": (n) => `${n.subject} accepted their invitation`,
  "email.delivery_failed": (n) => `An email to ${n.subject} could not be sent`,
};

const STATUS_VERB: Record<string, string> = { DISABLED: "disabled", ACTIVE: "re-enabled", INVITED: "restored" };

export function describeActivity(entry: Omit<RecentActivity, "at" | "id">, roleName: (key: string) => string): string {
  const display = (p: { name: string | null; email: string } | null, fallback: string) => p?.name || p?.email || fallback;
  const names: Names = {
    actor: display(entry.actor, "The system"),
    subject: display(entry.subject, "a removed user"),
    self: !entry.actor || entry.actor.id === entry.subject?.id,
    role: roleName(String(entry.metadata.roleKey ?? "")),
  };
  const verb = entry.action === "user.status_changed" && STATUS_VERB[String(entry.metadata.to)];
  if (verb) return `${names.actor} ${verb} the account of ${names.subject}`;
  const sentence = (SENTENCES as Record<string, ((n: Names) => string) | undefined>)[entry.action];
  const text = sentence ? sentence(names) : entry.action;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
