"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formText, guarded, type AdminActionState } from "@/lib/auth/actions/guarded";
import { getClientIp } from "@/lib/http/request-context";
import { PROGRAMME_ACTIONS, PROGRAMME_FIELDS, type ProgrammeField, type ProgrammeStatus } from "../domain/programme";
import {
  changeProgrammeStatus,
  createProgramme,
  deleteProgramme,
  programmeDeps,
  updateProgramme,
  type CreateProgrammeResult,
  type UpdateProgrammeResult,
} from "../server";

/** A rejected form gets its values back. */
export type ProgrammeFormState = AdminActionState & {
  values?: Record<ProgrammeField, string>;
  /** The programme that already has the code. */
  codeOwner?: string;
};

const programmePath = (id: string) => `/admin/programmes/${encodeURIComponent(id)}`;

const readValues = (formData: FormData) =>
  Object.fromEntries(PROGRAMME_FIELDS.map((f) => [f, formText(formData, f)])) as Record<ProgrammeField, string>;

type Rejection = Extract<CreateProgrammeResult | UpdateProgrammeResult, { status: "invalid" | "code_in_use" }>;

function explain(result: Rejection): ProgrammeFormState {
  return result.status === "invalid"
    ? { error: "Check the highlighted fields.", fieldErrors: result.fieldErrors }
    : { fieldErrors: { code: ["Another programme already uses this code."] }, codeOwner: result.by };
}

export async function createProgrammeAction(_prev: ProgrammeFormState, formData: FormData): Promise<ProgrammeFormState> {
  const values = readValues(formData);
  let target: string | null = null;
  const state = await guarded<ProgrammeFormState>("programmes.create", async (actor) => {
    const result = await createProgramme(programmeDeps, actor, values, { ip: await getClientIp() });
    if (result.status !== "created") return explain(result);
    target = `${programmePath(result.id)}?notice=created`;
    return {};
  });
  if (target) {
    revalidatePath("/admin/programmes");
    redirect(target);
  }
  return { ...state, values };
}

const STATUS_NAME: Record<ProgrammeStatus, string> = {
  DRAFT: "a draft",
  PUBLISHED: "published",
  IN_PROGRESS: "in progress",
  COMPLETED: "completed",
  ARCHIVED: "archived",
};

export async function updateProgrammeAction(_prev: ProgrammeFormState, formData: FormData): Promise<ProgrammeFormState> {
  const values = readValues(formData);
  const id = formText(formData, "id");
  let target: string | null = null;
  const state = await guarded<ProgrammeFormState>("programmes.update", async (actor) => {
    const input = { id, expectedUpdatedAt: formText(formData, "expectedUpdatedAt"), values };
    const result = await updateProgramme(programmeDeps, actor, input, { ip: await getClientIp() });
    switch (result.status) {
      case "updated":
      case "unchanged":
        target = `${programmePath(id)}?notice=${result.status}`;
        return {};
      case "not_found":
        return { error: "That programme was not found." };
      case "not_editable":
        return { error: `This programme is ${STATUS_NAME[result.current]} and can no longer be edited.` };
      case "conflict":
        return { error: "Someone else changed this programme after you opened this page. Open the programme again and repeat your changes." };
      default:
        return explain(result);
    }
  });
  if (target) {
    revalidatePath("/admin/programmes", "layout");
    redirect(target);
  }
  return { ...state, values };
}

const STATUS_DONE: Record<ProgrammeStatus, string> = {
  DRAFT: "The programme is a draft.",
  PUBLISHED: "The programme is published.",
  IN_PROGRESS: "The programme has started.",
  COMPLETED: "The programme is completed.",
  ARCHIVED: "The programme is archived.",
};

export async function changeProgrammeStatusAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const action = formText(formData, "action");
  // The outer check uses the action's own permission; the use case checks it again in its transaction.
  const permission = Object.hasOwn(PROGRAMME_ACTIONS, action) ? PROGRAMME_ACTIONS[action as keyof typeof PROGRAMME_ACTIONS].permission : "programmes.update";
  return guarded<AdminActionState>(permission, async (actor) => {
    const result = await changeProgrammeStatus(programmeDeps, actor, { id: formText(formData, "id"), action }, { ip: await getClientIp() });
    revalidatePath("/admin/programmes", "layout");
    switch (result.status) {
      case "changed":
        return {
          ok: result.enrolmentsStarted
            ? `${STATUS_DONE[result.to]} ${result.enrolmentsStarted} enrolled participant${result.enrolmentsStarted === 1 ? "" : "s"} started with it.`
            : STATUS_DONE[result.to],
        };
      case "unchanged":
        return { ok: "No change was needed." };
      case "not_found":
        return { error: "That programme was not found." };
      case "not_allowed":
        return { error: `That isn’t possible while the programme is ${STATUS_NAME[result.current]}.` };
      case "incomplete_grading":
        return { error: "Complete the grading first: enter the minimum, maximum and passing scores." };
    }
  });
}

export async function deleteProgrammeAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  let deleted = false;
  const state = await guarded<AdminActionState>("programmes.update", async (actor) => {
    const result = await deleteProgramme(programmeDeps, actor, { id: formText(formData, "id") }, { ip: await getClientIp() });
    switch (result.status) {
      case "deleted":
        deleted = true;
        return {};
      case "not_found":
        return { error: "That programme was not found." };
      case "not_allowed":
        return { error: `A programme that is ${STATUS_NAME[result.current]} can’t be deleted.` };
      case "has_enrolments":
        return { error: "This programme has enrolments, so it can’t be deleted. Their history is kept." };
    }
  });
  if (deleted) {
    revalidatePath("/admin/programmes", "layout");
    redirect("/admin/programmes?notice=deleted");
  }
  return state;
}
