import "server-only";
import { db } from "@/infrastructure/database/client";
import type { ParticipantDeps } from "./application/ports";
import { PrismaParticipantStore } from "./infrastructure/participant-store";

/** Server-only entry point of the participants module: wired dependencies and use cases. */
export const participantDeps: ParticipantDeps = { store: new PrismaParticipantStore(db), now: () => new Date() };
/** For modules that change participants inside their own transaction (imports). */
export { PrismaParticipantRepository } from "./infrastructure/prisma-participants";

export type * from "./application/ports";
export { createParticipant, setParticipantStatus, updateParticipant } from "./application/commands";
export type {
  CreateParticipantResult,
  DuplicateOverride,
  ParticipantStatusResult,
  UpdateParticipantResult,
} from "./application/commands";
export {
  CURRENT_STATUSES,
  getParticipant,
  getParticipantHistory,
  getParticipantOverview,
  listParticipants,
  PARTICIPANT_OVERVIEW_DAYS,
  PARTICIPANTS_PAGE_SIZE,
} from "./application/queries";
export type { HistoryChange, ParticipantHistoryEntry, ParticipantOverview, ParticipantView } from "./application/queries";
