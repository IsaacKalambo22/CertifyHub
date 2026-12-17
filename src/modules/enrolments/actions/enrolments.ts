"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formText, guarded, type AdminActionState } from "@/lib/auth/actions/guarded";
import { getClientIp } from "@/lib/http/request-context";
import { listParticipants, participantDeps } from "@/modules/participants/server";
import type { EnrolmentStatus } from "../domain/enrolment";
import { changeEnrolmentStatus, enrolledAmong, enrolmentDeps, enrolParticipants, type SkipReason } from "../server";

const programmePath = (id: string) => `/admin/programmes/${encodeURIComponent(id)}`;

export type Candidate = { id: string; participantNumber: string; name: string; email: string | null; enrolled: boolean };
export type CandidateSearch = { candidates?: Candidate[]; more?: boolean; error?: string };

/**
 * Active participants matching a search, marked if already in the programme.
 * A Server Action (a POST), so the search, usually a name, stays out of URLs
 * and history.
 */
export async function findCandidatesAction(programmeId: string, query: string): Promise<CandidateSearch> {
  return guarded<CandidateSearch>("enrolments.manage", async (actor) => {
    const term = query.trim().slice(0, 100);
    if (term.length < 2) return { candidates: [] };
    const found = await listParticipants(participantDeps, actor, { query: term, statuses: ["ACTIVE"], page: 1 });
    const enrolled = await enrolledAmong(enrolmentDeps, actor, programmeId, found.items.map((p) => p.id));
    return {
      candidates: found.items.map((p) => ({
        id: p.id,
        participantNumber: p.participantNumber,
        name: [p.firstName, p.middleName, p.lastName].filter(Boolean).join(" "),
        email: p.email,
        enrolled: enrolled.has(p.id),
      })),
      more: found.total > found.items.length,
    };
  });
}

const SKIP_TEXT: Record<SkipReason, string> = {
  not_found: "not found",
  participant_not_active: "not active",
  already_enrolled: "already enrolled",
  programme_full: "no place left",
};

export type EnrolState = AdminActionState & {
  /** Enrolment numbers of those enrolled just now. */
  enrolled?: Array<{ participantNumber: string; enrolmentNumber: string }>;
  skipped?: Array<{ participantNumber: string | null; reason: string }>;
};

export async function enrolParticipantsAction(_prev: EnrolState, formData: FormData): Promise<EnrolState> {
  const programmeId = formText(formData, "programmeId");
  const participantIds = formData.getAll("participantId").filter((v): v is string => typeof v === "string");
  return guarded<EnrolState>("enrolments.manage", async (actor) => {
    const result = await enrolParticipants(enrolmentDeps, actor, { programmeId, participantIds }, { ip: await getClientIp() });
    switch (result.status) {
      case "done": {
        revalidatePath(programmePath(programmeId), "layout");
        const n = result.enrolled.length;
        return {
          ok: n === 0 ? undefined : `${n} participant${n === 1 ? "" : "s"} enrolled.`,
          error: n === 0 ? "Nobody was enrolled." : undefined,
          enrolled: result.enrolled.map(({ participantNumber, enrolmentNumber }) => ({ participantNumber, enrolmentNumber })),
          skipped: result.skipped.map((s) => ({ participantNumber: s.participantNumber, reason: SKIP_TEXT[s.reason] })),
        };
      }
      case "none_selected":
        return { error: "Choose at least one participant." };
      case "too_many":
        return { error: `Enrol at most ${result.max} participants at a time.` };
      case "programme_not_found":
        return { error: "That programme was not found." };
      case "programme_closed":
        return { error: "This programme doesn’t take enrolments now. Only published and in-progress programmes do." };
    }
  });
}

export type EnrolmentStatusState = AdminActionState & { reasonError?: string; reason?: string };

/**
 * The buttons that made a change disappear with it (the new status offers
 * others), so a change ends on the enrolment's page with a notice.
 */
export async function changeEnrolmentStatusAction(_prev: EnrolmentStatusState, formData: FormData): Promise<EnrolmentStatusState> {
  const reason = formText(formData, "reason");
  const id = formText(formData, "id");
  let changedTo: EnrolmentStatus | null = null;
  const state: EnrolmentStatusState = await guarded<EnrolmentStatusState>("enrolments.manage", async (actor) => {
    const input = { id, action: formText(formData, "action"), reason };
    const result = await changeEnrolmentStatus(enrolmentDeps, actor, input, { ip: await getClientIp() });
    revalidatePath("/admin", "layout");
    switch (result.status) {
      case "changed":
        changedTo = result.to;
        return {};
      case "unchanged":
        return { ok: "No change was needed." };
      case "not_found":
        return { error: "That enrolment was not found." };
      case "not_allowed":
        return { error: "That change isn’t possible from the enrolment’s current status." };
      case "programme_not_ready":
        return { error: "The programme hasn’t reached that stage yet." };
      case "invalid":
        return { reasonError: result.reasonError };
    }
  });
  if (changedTo) redirect(`/admin/enrolments/${encodeURIComponent(id)}?notice=${String(changedTo).toLowerCase()}`);
  return { ...state, reason: state.ok ? undefined : reason };
}
