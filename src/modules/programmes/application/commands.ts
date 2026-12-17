import { ForbiddenError } from "@/lib/errors";
import { authoriseActor, type ActorRef, type RequestContext } from "@/modules/identity/server";
import {
  gradingGaps,
  isCodeLocked,
  isDeletable,
  isEditable,
  isoDay,
  isProgrammeAction,
  isRecordId,
  PROGRAMME_ACTIONS,
  PROGRAMME_FIELDS,
  programmeSchema,
  type ProgrammeField,
  type ProgrammeStatus,
  type ProgrammeValues,
} from "../domain/programme";
import type { ProgrammeDeps } from "./ports";

type Context = Pick<RequestContext, "ip">;
type FieldErrors = Record<string, string[] | undefined>;

type Invalid = { status: "invalid"; fieldErrors: FieldErrors };
/** Another programme of the organisation has this code. */
type CodeInUse = { status: "code_in_use"; by: string };

const auditBase = (actor: ActorRef, entityId: string, ctx: Context) => ({
  organisationId: actor.organisationId,
  actorId: actor.userId,
  entityType: "Programme" as const,
  entityId,
  ip: ctx.ip,
});

const asFieldErrors = (errors: Partial<Record<ProgrammeField, string>>): FieldErrors =>
  Object.fromEntries(Object.entries(errors).map(([field, message]) => [field, [message]]));

export type CreateProgrammeResult = { status: "created"; id: string } | Invalid | CodeInUse;

/** Creates a DRAFT programme. Its grading may still be incomplete; publishing checks it. */
export async function createProgramme(deps: ProgrammeDeps, actor: ActorRef, raw: unknown, ctx: Context): Promise<CreateProgrammeResult> {
  const parsed = programmeSchema.safeParse(raw);

  return deps.store.transaction(async (r): Promise<CreateProgrammeResult> => {
    const permissions = await authoriseActor(r.identity, actor, "programmes.create", { lock: true });
    // A taken code names the other programme, so whoever creates them must be allowed to see them.
    if (!permissions.has("programmes.read")) throw new ForbiddenError("programmes.read");
    if (!parsed.success) return { status: "invalid", fieldErrors: parsed.error.flatten().fieldErrors };
    const values = parsed.data;

    await r.programmes.lockCodes(actor.organisationId);
    const by = await r.programmes.findIdByCode(actor.organisationId, values.code);
    if (by) return { status: "code_in_use", by };

    const { id } = await r.programmes.create(actor.organisationId, values, actor.userId);
    await r.audit.record({ ...auditBase(actor, id, ctx), action: "programme.created", metadata: { code: values.code } });
    return { status: "created", id };
  });
}

export type UpdateProgrammeResult =
  | { status: "updated"; fields: ProgrammeField[] }
  | { status: "unchanged" }
  | { status: "not_found" }
  /** Completed or archived: read-only. */
  | { status: "not_editable"; current: ProgrammeStatus }
  /** Someone else saved the programme after this form was opened. */
  | { status: "conflict" }
  | Invalid
  | CodeInUse;

/**
 * Replaces the programme's details and grading; a field left out is cleared.
 * `expectedUpdatedAt` is the version the editor was looking at. Once published,
 * the code is fixed and the grading must stay complete.
 */
export async function updateProgramme(
  deps: ProgrammeDeps,
  actor: ActorRef,
  input: { id: string; expectedUpdatedAt: string; values: unknown },
  ctx: Context,
): Promise<UpdateProgrammeResult> {
  const parsed = programmeSchema.safeParse(input.values);

  return deps.store.transaction(async (r): Promise<UpdateProgrammeResult> => {
    const permissions = await authoriseActor(r.identity, actor, "programmes.update", { lock: true });
    if (!permissions.has("programmes.read")) throw new ForbiddenError("programmes.read");
    if (!isRecordId(input.id)) return { status: "not_found" };

    await r.programmes.lockCodes(actor.organisationId);
    const current = await r.programmes.lock(actor.organisationId, input.id);
    if (!current) return { status: "not_found" };
    if (!isEditable(current.status)) return { status: "not_editable", current: current.status };
    if (current.updatedAt.toISOString() !== input.expectedUpdatedAt) return { status: "conflict" };
    if (!parsed.success) return { status: "invalid", fieldErrors: parsed.error.flatten().fieldErrors };

    const values = parsed.data;
    if (isCodeLocked(current.status) && values.code !== current.code) {
      return { status: "invalid", fieldErrors: { code: ["The code can’t change once the programme is published"] } };
    }
    const gaps = current.status === "DRAFT" ? {} : gradingGaps(values);
    if (Object.keys(gaps).length > 0) return { status: "invalid", fieldErrors: asFieldErrors(gaps) };

    const fields = PROGRAMME_FIELDS.filter((f) => current[f] !== values[f]);
    if (fields.length === 0) return { status: "unchanged" };

    const by = fields.includes("code") ? await r.programmes.findIdByCode(actor.organisationId, values.code) : null;
    if (by) return { status: "code_in_use", by };

    await r.programmes.update(actor.organisationId, current.id, values, actor.userId);
    const only = (source: ProgrammeValues) => Object.fromEntries(fields.map((f) => [f, source[f]])) as Partial<ProgrammeValues>;
    await r.audit.record({
      ...auditBase(actor, current.id, ctx),
      action: "programme.updated",
      metadata: { fields },
      before: only(current),
      after: only(values),
    });
    return { status: "updated", fields };
  });
}

export type ProgrammeStatusResult =
  /** `enrolmentsStarted`: when starting, how many enrolled participants started with it. */
  | { status: "changed"; from: ProgrammeStatus; to: ProgrammeStatus; enrolmentsStarted?: number }
  | { status: "unchanged" }
  | { status: "not_found" }
  | { status: "not_allowed"; current: ProgrammeStatus }
  /** Publishing needs complete grading: these fields are missing. */
  | { status: "incomplete_grading"; fields: ProgrammeField[] };

/**
 * Publishes, starts, completes or archives: one step forward along the
 * lifecycle, never back. Starting also starts every ENROLLED enrolment;
 * completing records today's date and leaves enrolments to staff and results.
 */
export async function changeProgrammeStatus(
  deps: ProgrammeDeps,
  actor: ActorRef,
  input: { id: string; action: string },
  ctx: Context,
): Promise<ProgrammeStatusResult> {
  // An unknown action can't name a permission: it is treated like a missing programme, before any query.
  if (!isProgrammeAction(input.action)) return { status: "not_found" };
  const step = PROGRAMME_ACTIONS[input.action];

  return deps.store.transaction(async (r): Promise<ProgrammeStatusResult> => {
    await authoriseActor(r.identity, actor, step.permission, { lock: true });
    const current = isRecordId(input.id) ? await r.programmes.lock(actor.organisationId, input.id) : null;
    if (!current) return { status: "not_found" };
    if (current.status === step.to) return { status: "unchanged" };
    if (current.status !== step.from) return { status: "not_allowed", current: current.status };

    if (input.action === "publish") {
      const gaps = Object.keys(gradingGaps(current)) as ProgrammeField[];
      if (gaps.length > 0) return { status: "incomplete_grading", fields: gaps };
      // From M5 publishing also needs a certificate template (docs/WORKFLOWS.md §2).
    }
    // Archiving will also wait for open issuance batches (M5).

    const completionDate = input.action === "complete" ? isoDay(deps.now()) : undefined;
    await r.programmes.setStatus(actor.organisationId, current.id, step.to, actor.userId, completionDate);
    const enrolmentsStarted = input.action === "start" ? await r.programmes.startEnrolments(actor.organisationId, current.id, actor.userId) : undefined;
    await r.audit.record({
      ...auditBase(actor, current.id, ctx),
      action: "programme.status_changed",
      metadata: { from: current.status, to: step.to, ...(enrolmentsStarted !== undefined && { enrolmentsStarted }) },
    });
    return { status: "changed", from: current.status, to: step.to, ...(enrolmentsStarted !== undefined && { enrolmentsStarted }) };
  });
}

export type DeleteProgrammeResult =
  | { status: "deleted"; code: string }
  | { status: "not_found" }
  | { status: "not_allowed"; current: ProgrammeStatus }
  /** Enrolments are history, even withdrawn ones: the programme stays. */
  | { status: "has_enrolments"; count: number };

/**
 * Removes a programme that hasn't started and has no enrolments of any status
 * (the enrolment foreign key refuses it as well). Its audit entries stay.
 */
export async function deleteProgramme(deps: ProgrammeDeps, actor: ActorRef, input: { id: string }, ctx: Context): Promise<DeleteProgrammeResult> {
  return deps.store.transaction(async (r): Promise<DeleteProgrammeResult> => {
    await authoriseActor(r.identity, actor, "programmes.update", { lock: true });
    const current = isRecordId(input.id) ? await r.programmes.lock(actor.organisationId, input.id) : null;
    if (!current) return { status: "not_found" };
    if (!isDeletable(current.status)) return { status: "not_allowed", current: current.status };
    const enrolments = await r.programmes.countEnrolments(actor.organisationId, current.id);
    if (enrolments > 0) return { status: "has_enrolments", count: enrolments };

    await r.programmes.delete(actor.organisationId, current.id);
    await r.audit.record({ ...auditBase(actor, current.id, ctx), action: "programme.deleted", metadata: { code: current.code } });
    return { status: "deleted", code: current.code };
  });
}
