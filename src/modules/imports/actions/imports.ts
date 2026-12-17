"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/auth/dal";
import { formText, guarded, type AdminActionState } from "@/lib/auth/actions/guarded";
import { DomainError } from "@/lib/errors";
import { getClientIp } from "@/lib/http/request-context";
import { IMPORT_PERMISSIONS, isImportType, type ImportStatus, type MappingProblem } from "../domain/import";
import { MAX_FILE_BYTES, MAX_ROWS, type FileProblem } from "../domain/limits";
import {
  cancelImport,
  importDeps,
  markImportReady,
  reopenImportReview,
  runImport,
  saveMapping,
  setRowActions,
  uploadImport,
} from "../server";

const importPath = (id: string) => `/admin/imports/${encodeURIComponent(id)}`;
const withNotice = (id: string, notice: string) => `${importPath(id)}?notice=${notice}`;

/**
 * For batch actions: a signed-in, verified actor. The use case checks the
 * permissions of the batch's type, which only it knows.
 */
async function asActor<S extends AdminActionState>(work: (actor: { userId: string; organisationId: string }) => Promise<S>): Promise<S> {
  try {
    const actor = await requireActor();
    return await work({ userId: actor.userId, organisationId: actor.organisationId });
  } catch (error) {
    if (error instanceof DomainError) return { error: error.message } as S;
    throw error;
  }
}

const STATUS_TEXT: Record<ImportStatus, string> = {
  UPLOADED: "is waiting for its columns",
  AWAITING_REVIEW: "is in review",
  READY: "is ready to run",
  PROCESSING: "is running",
  COMPLETED: "has finished",
  COMPLETED_WITH_ERRORS: "has finished",
  FAILED: "has finished",
  CANCELLED: "was cancelled",
};
const notAllowed = (current: ImportStatus) => ({ error: `This can't be done now: the import ${STATUS_TEXT[current]}.` });
const NOT_FOUND = { error: "That import was not found." };

const FILE_PROBLEMS: Record<FileProblem, string> = {
  missing: "Choose a file to upload.",
  empty: "The file is empty.",
  too_large: `The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`,
  wrong_type: "Upload a .csv or .xlsx file.",
  not_utf8: "Save the CSV with UTF-8 encoding and upload it again.",
  malformed: "The file couldn't be read. Save it again as .csv or .xlsx and retry.",
  macro_enabled: "Files with macros aren't accepted. Save the workbook as a plain .xlsx file.",
  too_big_unzipped: "The workbook is too large once unpacked. Keep only the sheet to import.",
  no_header: "The file has no header row.",
  no_rows: "The file has a header but no rows.",
  too_many_rows: `The file has more than ${MAX_ROWS.toLocaleString("en-GB")} rows. Split it into smaller files.`,
  too_many_columns: "The file has too many columns. Keep only the columns to import.",
};

export type UploadState = AdminActionState;

export async function uploadImportAction(_prev: UploadState, formData: FormData): Promise<UploadState> {
  const type = formText(formData, "type");
  const programmeId = formText(formData, "programmeId");
  const entry = formData.get("file");
  if (!isImportType(type)) return { error: "Choose what to import." };

  const result = await guarded<UploadState & { id?: string }>(IMPORT_PERMISSIONS[type][0], async (actor) => {
    const file =
      entry instanceof File && entry.size > 0
        ? { name: entry.name, type: entry.type, size: entry.size, bytes: entry.size > MAX_FILE_BYTES ? new Uint8Array() : new Uint8Array(await entry.arrayBuffer()) }
        : null;
    // Too large: say so without reading it.
    const outcome = file && file.size > MAX_FILE_BYTES ? ({ status: "rejected", problem: "too_large" } as const) : await uploadImport(importDeps, actor, { type, programmeId, file }, { ip: await getClientIp() });
    switch (outcome.status) {
      case "uploaded":
        return { id: outcome.id };
      case "rejected":
        return { fieldErrors: { file: [FILE_PROBLEMS[outcome.problem]] } };
      case "invalid_type":
        return { error: "Choose what to import." };
      case "programme_not_found":
        return { fieldErrors: { programmeId: ["Choose a programme."] } };
      case "programme_closed":
        return { fieldErrors: { programmeId: ["This programme doesn't take enrolments now."] } };
    }
  });
  if ("id" in result && result.id) {
    revalidatePath("/admin/imports");
    redirect(importPath(result.id));
  }
  return result;
}

const MAPPING_TEXT = (problem: MappingProblem, label: (key: string) => string) => {
  switch (problem.kind) {
    case "missing":
      return problem.field.includes("|")
        ? `Choose a column for ${problem.field.split("|").map(label).join(" or ")}.`
        : `Choose a column for ${label(problem.field)}.`;
    case "used_twice":
      return `${label(problem.field)} is chosen for more than one column.`;
    case "unknown_field":
      return `Column ${problem.column + 1} has an unknown field.`;
  }
};

export async function saveMappingAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const id = formText(formData, "id");
  const columns = Number(formText(formData, "columns"));
  const mapping = Array.from({ length: Number.isInteger(columns) && columns > 0 && columns <= 50 ? columns : 0 }, (_, i) => formText(formData, `column:${i}`) || null);
  const labels = new Map(formData.getAll("label").filter((v): v is string => typeof v === "string").map((v) => v.split("=", 2) as [string, string]));
  const result = await asActor<AdminActionState>(async (actor) => {
    const outcome = await saveMapping(importDeps, actor, { id, mapping });
    switch (outcome.status) {
      case "checked":
        return { ok: "checked" };
      case "not_found":
        return NOT_FOUND;
      case "not_allowed":
        return notAllowed(outcome.current);
      case "expired":
        return { error: "The uploaded rows have expired. Upload the file again." };
      case "invalid":
        return { error: outcome.problems.map((p) => MAPPING_TEXT(p, (k) => labels.get(k) ?? k)).join(" ") };
    }
  });
  if (result.ok) {
    revalidatePath(importPath(id));
    redirect(withNotice(id, "checked"));
  }
  return result;
}

export async function setRowActionsAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const id = formText(formData, "id");
  const actions = [...formData.entries()].flatMap(([key, value]) =>
    key.startsWith("action:") && typeof value === "string" ? [{ rowId: key.slice("action:".length), action: value }] : [],
  );
  return asActor<AdminActionState>(async (actor) => {
    const outcome = await setRowActions(importDeps, actor, { id, actions });
    switch (outcome.status) {
      case "saved":
        revalidatePath(importPath(id));
        return { ok: outcome.changed === 0 ? "No decisions changed." : `${outcome.changed} decision${outcome.changed === 1 ? "" : "s"} saved.` };
      case "not_found":
        return NOT_FOUND;
      case "not_allowed":
        return notAllowed(outcome.current);
      case "invalid":
        return { error: "One of the choices isn't available for its row. Reload the page and try again." };
    }
  });
}

export type ReadyState = AdminActionState & { reasonError?: string; reason?: string };

export async function markReadyAction(_prev: ReadyState, formData: FormData): Promise<ReadyState> {
  const id = formText(formData, "id");
  const reason = formText(formData, "duplicateReason");
  const result = await asActor<ReadyState>(async (actor) => {
    const outcome = await markImportReady(importDeps, actor, { id, duplicateReason: reason });
    switch (outcome.status) {
      case "ready":
        return { ok: "ready" };
      case "not_found":
        return NOT_FOUND;
      case "not_allowed":
        return notAllowed(outcome.current);
      case "nothing_to_import":
        return { error: "No row would be imported. Fix the file and upload it again, or change the decisions." };
      case "reason_required":
        return { reasonError: outcome.error, reason };
      case "programme_closed":
        return { error: "The programme doesn't take enrolments now." };
    }
  });
  if (result.ok) {
    revalidatePath(importPath(id));
    redirect(withNotice(id, "ready"));
  }
  return result;
}

export async function reopenReviewAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const id = formText(formData, "id");
  const result = await asActor<AdminActionState>(async (actor) => {
    const outcome = await reopenImportReview(importDeps, actor, { id });
    if (outcome.status === "reopened") return { ok: "reopened" };
    return outcome.status === "not_found" ? NOT_FOUND : notAllowed(outcome.current);
  });
  if (result.ok) {
    revalidatePath(importPath(id));
    redirect(importPath(id));
  }
  return result;
}

export async function cancelImportAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const id = formText(formData, "id");
  const result = await asActor<AdminActionState>(async (actor) => {
    const outcome = await cancelImport(importDeps, actor, { id }, { ip: await getClientIp() });
    if (outcome.status === "cancelled") return { ok: "cancelled" };
    return outcome.status === "not_found" ? NOT_FOUND : notAllowed(outcome.current);
  });
  if (result.ok) {
    revalidatePath(importPath(id));
    revalidatePath("/admin/imports");
    redirect(withNotice(id, "cancelled"));
  }
  return result;
}

export async function runImportAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const id = formText(formData, "id");
  const idempotencyKey = formText(formData, "idempotencyKey");
  const result = await asActor<AdminActionState>(async (actor) => {
    const outcome = await runImport(importDeps, actor, { id, idempotencyKey }, { ip: await getClientIp() });
    switch (outcome.status) {
      case "finished":
      case "already_run":
        return { ok: "finished" };
      case "in_progress":
        return { error: "This import is already running. Reload the page in a moment." };
      case "not_found":
        return NOT_FOUND;
      case "not_allowed":
        return notAllowed(outcome.current);
      case "invalid_key":
        return { error: "Reload the page and try again." };
    }
  });
  if (result.ok) {
    revalidatePath(importPath(id));
    revalidatePath("/admin/imports");
    revalidatePath("/admin/participants");
    revalidatePath("/admin/programmes", "layout");
    redirect(withNotice(id, "finished"));
  }
  return result;
}
