import type { ActivitySubject, AuditAction, RecentActivity } from "@/modules/audit";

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
  "participant.created": (n) => `${n.actor} added ${n.subject}`,
  "participant.updated": (n) => `${n.actor} edited ${n.subject}`,
  "participant.status_changed": (n) => `${n.actor} changed the status of ${n.subject}`,
  "participant.duplicate_overridden": (n) => `${n.actor} saved ${n.subject} despite a possible duplicate`,
  "programme.created": (n) => `${n.actor} created ${n.subject}`,
  "programme.updated": (n) => `${n.actor} edited ${n.subject}`,
  "programme.status_changed": (n) => `${n.actor} changed the status of ${n.subject}`,
  "programme.deleted": (n) => `${n.actor} deleted ${n.subject}`,
  "enrolment.created": (n) => `${n.actor} created ${n.subject}`,
  "enrolment.status_changed": (n) => `${n.actor} changed the status of ${n.subject}`,
  "import.created": (n) => `${n.actor} uploaded ${n.subject}`,
  "import.cancelled": (n) => `${n.actor} cancelled ${n.subject}`,
  "import.confirmed": (n) => `${n.actor} ran ${n.subject}`,
  "import.completed": (n) => `${n.subject} finished`,
};

const STATUS_VERB: Record<string, string> = { DISABLED: "disabled", ACTIVE: "re-enabled", INVITED: "restored" };

const PARTICIPANT_STATUS_VERB: Record<string, string> = { ACTIVE: "activated", INACTIVE: "deactivated", ARCHIVED: "archived" };

const PROGRAMME_STATUS_VERB: Record<string, string> = { PUBLISHED: "published", IN_PROGRESS: "started", COMPLETED: "completed", ARCHIVED: "archived" };

const ENROLMENT_STATUS_VERB: Record<string, string> = {
  ENROLLED: "confirmed",
  IN_PROGRESS: "started",
  COMPLETED: "completed",
  WITHDRAWN: "recorded the withdrawal of",
  CANCELLED: "cancelled",
};

/** How an entry's subject is named in activity text and links. */
export function subjectName(subject: ActivitySubject | null): string {
  if (!subject) return "a removed user";
  switch (subject.kind) {
    case "participant":
      return `participant ${subject.participantNumber}`;
    case "programme":
      return `programme ${subject.code}`;
    case "enrolment":
      return `enrolment ${subject.enrolmentNumber}`;
    case "import":
      return subject.type === "PARTICIPANTS" ? "a participant import" : "an enrolment import";
    default:
      return subject.name || subject.email;
  }
}

/** A deleted programme has no row to name it; its deletion entry kept the code. */
function missingSubjectName(entry: Pick<RecentActivity, "entityType" | "metadata">): string {
  if (entry.entityType !== "Programme") return subjectName(null);
  return typeof entry.metadata.code === "string" ? `programme ${entry.metadata.code}` : "a deleted programme";
}

export function describeActivity(entry: Omit<RecentActivity, "at" | "id">, roleName: (key: string) => string): string {
  const names: Names = {
    actor: entry.actor?.name || entry.actor?.email || "The system",
    subject: entry.subject ? subjectName(entry.subject) : missingSubjectName(entry),
    self: !entry.actor || entry.actor.id === entry.subject?.id,
    role: roleName(String(entry.metadata.roleKey ?? "")),
  };
  const verb = entry.action === "user.status_changed" && STATUS_VERB[String(entry.metadata.to)];
  if (verb) return `${names.actor} ${verb} the account of ${names.subject}`;
  const participantVerb = entry.action === "participant.status_changed" && PARTICIPANT_STATUS_VERB[String(entry.metadata.to)];
  if (participantVerb) return `${names.actor} ${participantVerb} ${names.subject}`;
  const programmeVerb = entry.action === "programme.status_changed" && PROGRAMME_STATUS_VERB[String(entry.metadata.to)];
  if (programmeVerb) return `${names.actor} ${programmeVerb} ${names.subject}`;
  const enrolmentVerb = entry.action === "enrolment.status_changed" && ENROLMENT_STATUS_VERB[String(entry.metadata.to)];
  if (enrolmentVerb) return `${names.actor} ${enrolmentVerb} ${names.subject}`;
  const sentence = (SENTENCES as Record<string, ((n: Names) => string) | undefined>)[entry.action];
  const text = sentence ? sentence(names) : entry.action;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
