"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formText, guarded, type AdminActionState } from "@/lib/auth/actions/guarded";
import { requirePermissionForPage } from "@/lib/auth/dal";
import { getClientIp } from "@/lib/http/request-context";
import { PARTICIPANT_FIELDS, type DuplicateRule, type ParticipantField, type ParticipantStatus } from "../domain/participant";
import {
  createParticipant,
  participantDeps,
  setParticipantStatus,
  updateParticipant,
  type CreateParticipantResult,
  type DuplicateOverride,
} from "../server";
import { listHref, parseListParams } from "./list-params";
import { storeSearchTerm } from "./search-cookie";

type Match = { id: string; participantNumber: string; name: string; status: ParticipantStatus; rules: DuplicateRule[] };

/** A rejected form gets its values back, and the records it may duplicate. */
export type ParticipantFormState = AdminActionState & {
  values?: Record<ParticipantField, string>;
  matches?: Match[];
  reason?: string;
  reasonError?: string;
  /** The participant who already has the email address. */
  emailOwner?: { id: string; participantNumber: string };
};

const participantPath = (id: string) => `/admin/participants/${encodeURIComponent(id)}`;

const readValues = (formData: FormData) =>
  Object.fromEntries(PARTICIPANT_FIELDS.map((f) => [f, formText(formData, f)])) as Record<ParticipantField, string>;

/** Present only once the form showed a warning: the records it listed, and the reason typed below them. */
function readOverride(formData: FormData): DuplicateOverride | undefined {
  const acknowledgedIds = formData.getAll("acknowledgedId").filter((v): v is string => typeof v === "string");
  return acknowledgedIds.length > 0 ? { acknowledgedIds, reason: formText(formData, "overrideReason") } : undefined;
}

type Rejection = Exclude<CreateParticipantResult, { status: "created" }>;

function explain(result: Rejection): ParticipantFormState {
  switch (result.status) {
    case "invalid":
      return { error: "Check the highlighted fields.", fieldErrors: result.fieldErrors };
    case "email_in_use": {
      const { id, participantNumber, status } = result.by;
      return {
        fieldErrors: { email: [`${status === "ARCHIVED" ? "Archived participant" : "Participant"} ${participantNumber} already has this email address.`] },
        emailOwner: { id, participantNumber },
      };
    }
    case "possible_duplicates":
      return {
        reasonError: result.reasonError,
        matches: result.matches.map((m) => ({
          id: m.id,
          participantNumber: m.participantNumber,
          name: [m.firstName, m.middleName, m.lastName].filter(Boolean).join(" "),
          status: m.status,
          rules: m.rules,
        })),
      };
  }
}

export async function createParticipantAction(_prev: ParticipantFormState, formData: FormData): Promise<ParticipantFormState> {
  const values = readValues(formData);
  let target: string | null = null;
  const state = await guarded<ParticipantFormState>("participants.create", async (actor) => {
    const result = await createParticipant(participantDeps, actor, values, { ip: await getClientIp() }, readOverride(formData));
    if (result.status !== "created") return explain(result);
    target = `${participantPath(result.id)}?notice=created`;
    return {};
  });
  if (target) {
    revalidatePath("/admin/participants");
    redirect(target);
  }
  return { ...state, values, reason: formText(formData, "overrideReason") };
}

export async function updateParticipantAction(_prev: ParticipantFormState, formData: FormData): Promise<ParticipantFormState> {
  const values = readValues(formData);
  const id = formText(formData, "id");
  let target: string | null = null;
  const state = await guarded<ParticipantFormState>("participants.update", async (actor) => {
    const result = await updateParticipant(
      participantDeps,
      actor,
      { id, expectedUpdatedAt: formText(formData, "expectedUpdatedAt"), values },
      { ip: await getClientIp() },
      readOverride(formData),
    );
    switch (result.status) {
      case "updated":
      case "unchanged":
        target = `${participantPath(id)}?notice=${result.status}`;
        return {};
      case "not_found":
        return { error: "That participant was not found." };
      case "archived":
        return { error: "This participant is archived. Restore the record before editing it." };
      case "conflict":
        return { error: "Someone else changed this participant after you opened this page. Open the participant again and repeat your changes." };
      default:
        return explain(result);
    }
  });
  if (target) {
    revalidatePath("/admin/participants", "layout");
    redirect(target);
  }
  return { ...state, values, reason: formText(formData, "overrideReason") };
}

const STATUS_DONE: Record<ParticipantStatus, string> = {
  ACTIVE: "The participant is active.",
  INACTIVE: "The participant is inactive.",
  ARCHIVED: "The participant is archived.",
};

export async function setParticipantStatusAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  return guarded<AdminActionState>("participants.update", async (actor) => {
    const input = { id: formText(formData, "id"), status: formText(formData, "status") };
    const result = await setParticipantStatus(participantDeps, actor, input, { ip: await getClientIp() });
    revalidatePath("/admin/participants", "layout");
    switch (result.status) {
      case "changed":
        return { ok: STATUS_DONE[result.to] };
      case "unchanged":
        return { ok: "No change was needed." };
      case "not_found":
        return { error: "That participant was not found." };
      case "not_allowed":
        return { error: "That status change isn’t allowed. Restore an archived participant first." };
    }
  });
}

/** Applies the directory's search and filters. The search term goes into a cookie, not the URL. */
export async function searchParticipantsAction(formData: FormData): Promise<void> {
  await requirePermissionForPage("participants.read"); // a plain form: an expired session leads to sign-in, not an error
  const term = formText(formData, "q").trim().slice(0, 100);
  await storeSearchTerm(term);
  const filters = parseListParams({ status: formText(formData, "status"), email: formText(formData, "email") });
  redirect(listHref({ ...filters, searching: term !== "" }));
}
