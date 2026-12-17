import { ForbiddenError } from "@/lib/errors";
import { authoriseActor, type ActorRef, type RequestContext } from "@/modules/identity/server";
import type { ProgrammeStatus } from "@/modules/programmes";
import {
  acceptsEnrolments,
  ENROLMENT_ACTIONS,
  initialStaffStatus,
  isEnrolmentAction,
  isRecordId,
  MAX_BULK_ENROLMENT,
  reasonSchema,
  targetStatus,
  type EnrolmentStatus,
} from "../domain/enrolment";
import type { EnrolmentDeps } from "./ports";

type Context = Pick<RequestContext, "ip">;

const auditBase = (actor: ActorRef, entityId: string, ctx: Context) => ({
  organisationId: actor.organisationId,
  actorId: actor.userId,
  entityType: "Enrolment" as const,
  entityId,
  ip: ctx.ip,
});

export type SkipReason = "not_found" | "participant_not_active" | "already_enrolled" | "programme_full";

export type EnrolResult =
  | {
      status: "done";
      enrolled: Array<{ participantId: string; participantNumber: string; enrolmentId: string; enrolmentNumber: string }>;
      /** In the order given. Nothing about them changed. */
      skipped: Array<{ participantId: string; participantNumber: string | null; reason: SkipReason }>;
    }
  | { status: "none_selected" }
  | { status: "too_many"; max: number }
  | { status: "programme_not_found" }
  /** Only published and in-progress programmes take enrolments. */
  | { status: "programme_closed"; current: ProgrammeStatus };

/**
 * Enrols staff-chosen participants in a programme, one enrolment each. Every
 * participant is checked on its own (active, not already enrolled, a place
 * left); those that can't be enrolled are reported and the rest go ahead.
 * Places are counted under the programme's lock, so the capacity holds when
 * several people enrol at once.
 */
export async function enrolParticipants(
  deps: EnrolmentDeps,
  actor: ActorRef,
  input: { programmeId: string; participantIds: readonly string[] },
  ctx: Context,
): Promise<EnrolResult> {
  const ids = [...new Set(input.participantIds)];
  if (ids.length > MAX_BULK_ENROLMENT) return { status: "too_many", max: MAX_BULK_ENROLMENT };

  return deps.store.transaction(async (r): Promise<EnrolResult> => {
    const permissions = await authoriseActor(r.identity, actor, "enrolments.manage", { lock: true });
    // The result names participants and the programme, so the actor must be allowed to see both.
    for (const needed of ["participants.read", "programmes.read"] as const) {
      if (!permissions.has(needed)) throw new ForbiddenError(needed);
    }
    if (ids.length === 0) return { status: "none_selected" };
    const programme = isRecordId(input.programmeId) ? await r.enrolments.lockProgramme(actor.organisationId, input.programmeId) : null;
    if (!programme) return { status: "programme_not_found" };
    if (!acceptsEnrolments(programme.status)) return { status: "programme_closed", current: programme.status };

    let placesLeft = programme.capacity === null ? Infinity : programme.capacity - (await r.enrolments.countActive(actor.organisationId, programme.id));
    const valid = ids.filter(isRecordId);
    const found = new Map((await r.enrolments.lockParticipants(actor.organisationId, valid)).map((p) => [p.id, p]));
    const alreadyIn = await r.enrolments.activeParticipantIds(actor.organisationId, programme.id, [...found.keys()]);
    const status = initialStaffStatus(programme.status);

    const result: Extract<EnrolResult, { status: "done" }> = { status: "done", enrolled: [], skipped: [] };
    for (const id of ids) {
      const participant = found.get(id);
      const skip = (reason: SkipReason) => result.skipped.push({ participantId: id, participantNumber: participant?.participantNumber ?? null, reason });
      if (!participant) skip("not_found");
      else if (participant.status !== "ACTIVE") skip("participant_not_active");
      else if (alreadyIn.has(id)) skip("already_enrolled");
      else if (placesLeft <= 0) skip("programme_full");
      else {
        const enrolmentNumber = await r.enrolments.allocateNumber(actor.organisationId);
        const enrolment = { participantId: id, programmeId: programme.id, enrolmentNumber, source: "ADMIN" as const, status };
        const { id: enrolmentId } = await r.enrolments.create(actor.organisationId, enrolment, actor.userId);
        await r.audit.record({
          ...auditBase(actor, enrolmentId, ctx),
          action: "enrolment.created",
          metadata: { enrolmentNumber, participantId: id, programmeId: programme.id, source: "ADMIN", status },
        });
        result.enrolled.push({ participantId: id, participantNumber: participant.participantNumber, enrolmentId, enrolmentNumber });
        placesLeft -= 1;
      }
    }
    return result;
  });
}

export type EnrolmentStatusResult =
  | { status: "changed"; from: EnrolmentStatus; to: EnrolmentStatus }
  | { status: "unchanged" }
  | { status: "not_found" }
  | { status: "not_allowed"; current: EnrolmentStatus }
  /** The programme isn't at a stage that allows this, e.g. starting before the programme has started. */
  | { status: "programme_not_ready"; programmeStatus: ProgrammeStatus }
  | { status: "invalid"; reasonError: string };

/** Confirms, starts, completes, withdraws or cancels one enrolment. Withdrawing and cancelling need a reason. */
export async function changeEnrolmentStatus(
  deps: EnrolmentDeps,
  actor: ActorRef,
  input: { id: string; action: string; reason?: string },
  ctx: Context,
): Promise<EnrolmentStatusResult> {
  if (!isEnrolmentAction(input.action)) return { status: "not_found" };
  const action = input.action;
  const rule = ENROLMENT_ACTIONS[action];

  return deps.store.transaction(async (r): Promise<EnrolmentStatusResult> => {
    await authoriseActor(r.identity, actor, "enrolments.manage", { lock: true });
    const peek = isRecordId(input.id) ? await r.enrolments.find(actor.organisationId, input.id) : null;
    // The programme first (the lock order), then the enrolment, read again under its lock.
    const programme = peek && (await r.enrolments.lockProgramme(actor.organisationId, peek.programmeId));
    const current = programme && (await r.enrolments.lock(actor.organisationId, peek.id));
    if (!programme || !current) return { status: "not_found" };

    const to = targetStatus(action, programme.status);
    if (current.status === to) return { status: "unchanged" };
    if (!(rule.from as readonly string[]).includes(current.status)) return { status: "not_allowed", current: current.status };
    if (rule.programme && !(rule.programme as readonly string[]).includes(programme.status)) {
      return { status: "programme_not_ready", programmeStatus: programme.status };
    }
    let reason: string | null = null;
    if (rule.reason) {
      const parsed = reasonSchema.safeParse(input.reason ?? "");
      if (!parsed.success) return { status: "invalid", reasonError: parsed.error.issues[0].message };
      reason = parsed.data;
    }

    await r.enrolments.setStatus(actor.organisationId, current, to, { actorId: actor.userId, reason, at: deps.now() });
    await r.audit.record({
      ...auditBase(actor, current.id, ctx),
      action: "enrolment.status_changed",
      metadata: { from: current.status, to },
      ...(reason !== null && { after: { reason } }),
    });
    return { status: "changed", from: current.status, to };
  });
}
