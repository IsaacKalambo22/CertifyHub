import { acceptsEnrolments, initialStaffStatus } from "@/modules/enrolments";
import { IMPORT_PERMISSIONS, type RowError } from "../../domain/import";
import { ENROLMENT_IDENTIFIERS, ENROLMENT_IMPORT_FIELDS, parseEnrolmentRow } from "../../domain/enrolment-rows";
import type { ImportDefinition, ImportRow, RowOutcome, RowVerdict } from "../ports";

/** What a checked enrolment row stores. */
type Staged = { participantId: string; participantNumber: string };

const note = (message: string, field: string | null = null): RowError[] => [{ field, message }];

/**
 * Enrolment imports into the batch's programme. Rows name existing
 * participants by number, else by email; a row that names nobody is UNMATCHED,
 * and one whose participant is already in the programme is a DUPLICATE that is
 * skipped. Places are counted under the programme's lock when committing, as
 * for enrolments made by hand.
 */
export const enrolmentImport: ImportDefinition = {
  type: "ENROLMENTS",
  fields: ENROLMENT_IMPORT_FIELDS,
  requireOneOf: ENROLMENT_IDENTIFIERS,
  permissions: IMPORT_PERMISSIONS.ENROLMENTS,

  async validate(r, ctx, rows) {
    const parsed = rows.map((row) => ({ row, result: parseEnrolmentRow(row.values) }));
    const keys = parsed.flatMap(({ result }) => (result.ok ? [result.key] : []));
    const unique = (list: Array<string | null>) => [...new Set(list.filter((v): v is string => v !== null))];
    const { organisationId } = ctx;
    const byNumber = new Map((await r.participants.findByNumbers(organisationId, unique(keys.map((k) => k.participantNumber)))).map((p) => [p.participantNumber, p]));
    const byEmail = new Map((await r.participants.findByEmails(organisationId, unique(keys.map((k) => k.email)))).map((p) => [p.email!, p]));
    const enrolled = ctx.programmeId
      ? await r.enrolments.activeParticipantIds(organisationId, ctx.programmeId, [...new Set([...byNumber.values(), ...byEmail.values()].map((p) => p.id))])
      : new Set<string>();
    const firstRowFor = new Map<string, number>();

    return parsed.map(({ row, result }): RowVerdict => {
      const base = { rowNumber: row.rowNumber, errors: [] as RowError[], normalisedData: null, matches: null };
      if (!result.ok) return { ...base, status: "INVALID", errors: result.errors };
      const { participantNumber, email } = result.key;

      const participant = participantNumber ? byNumber.get(participantNumber) : byEmail.get(email!);
      if (!participant) {
        return participantNumber
          ? { ...base, status: "UNMATCHED", errors: note("No participant has this number", "participantNumber") }
          : { ...base, status: "UNMATCHED", errors: note("No participant has this email", "email") };
      }
      if (participantNumber && email && participant.email !== email) {
        return { ...base, status: "INVALID", errors: note(`The email doesn't belong to ${participant.participantNumber}`, "email") };
      }
      if (participant.status !== "ACTIVE") {
        return { ...base, status: "INVALID", errors: note(`${participant.participantNumber} isn't active`) };
      }
      const earlier = firstRowFor.get(participant.id);
      if (earlier !== undefined) return { ...base, status: "INVALID", errors: note(`Same participant as row ${earlier}`) };
      firstRowFor.set(participant.id, row.rowNumber);

      const staged: Staged = { participantId: participant.id, participantNumber: participant.participantNumber };
      if (enrolled.has(participant.id)) {
        const matches = { kind: "ENROLLED" as const, participants: [{ id: participant.id, participantNumber: participant.participantNumber, rules: [] }] };
        return { ...base, status: "DUPLICATE", normalisedData: staged, matches };
      }
      return { ...base, status: "VALID", normalisedData: staged };
    });
  },

  async commit(r, ctx, rows) {
    const { organisationId, userId } = ctx.actor;
    const failAll = (message: string) => rows.map((row): RowOutcome => ({ id: row.id, status: "FAILED", errors: note(message), targetEntityId: null }));
    const programme = ctx.batch.programmeId ? await r.enrolments.lockProgramme(organisationId, ctx.batch.programmeId) : null;
    if (!programme) return failAll("The programme no longer exists");
    if (!acceptsEnrolments(programme.status)) return failAll("The programme doesn't take enrolments now");

    const staged = (row: ImportRow) => row.normalisedData as Staged | null;
    const ids = [...new Set(rows.flatMap((row) => (row.status === "VALID" && staged(row) ? [staged(row)!.participantId] : [])))];
    const participants = new Map((await r.enrolments.lockParticipants(organisationId, ids)).map((p) => [p.id, p]));
    const alreadyIn = await r.enrolments.activeParticipantIds(organisationId, programme.id, [...participants.keys()]);
    let placesLeft = programme.capacity === null ? Infinity : programme.capacity - (await r.enrolments.countActive(organisationId, programme.id));
    const status = initialStaffStatus(programme.status);

    const outcomes: RowOutcome[] = [];
    for (const row of rows) {
      const done = (s: RowOutcome["status"], errors: RowError[] = [], target: string | null = null) =>
        outcomes.push({ id: row.id, status: s, errors, targetEntityId: target });
      const data = staged(row);
      const participant = data && participants.get(data.participantId);
      if (row.status === "DUPLICATE") done("SKIPPED", note("Already enrolled"));
      else if (!data) done("FAILED", note("The row's data has expired"));
      else if (!participant) done("FAILED", note(`${data.participantNumber} no longer exists`));
      else if (participant.status !== "ACTIVE") done("FAILED", note(`${participant.participantNumber} isn't active`));
      else if (alreadyIn.has(participant.id)) done("SKIPPED", note("Already enrolled"));
      else if (placesLeft <= 0) done("FAILED", note("No place left in the programme"));
      else {
        const enrolmentNumber = await r.enrolments.allocateNumber(organisationId);
        const enrolment = { participantId: participant.id, programmeId: programme.id, enrolmentNumber, source: "IMPORT" as const, status, importBatchId: ctx.batch.id };
        const { id } = await r.enrolments.create(organisationId, enrolment, userId);
        await r.audit.record({
          organisationId,
          actorId: userId,
          entityType: "Enrolment",
          entityId: id,
          ip: ctx.ip,
          action: "enrolment.created",
          metadata: { enrolmentNumber, participantId: participant.id, programmeId: programme.id, source: "IMPORT", status, importBatchId: ctx.batch.id },
        });
        alreadyIn.add(participant.id);
        placesLeft -= 1;
        done("COMMITTED", [], id);
      }
    }
    return outcomes;
  },
};
