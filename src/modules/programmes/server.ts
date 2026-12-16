import "server-only";
import { db } from "@/infrastructure/database/client";
import type { ProgrammeDeps } from "./application/ports";
import { PrismaProgrammeStore } from "./infrastructure/programme-store";

/** Server-only entry point of the programmes module: wired dependencies and use cases. */
export const programmeDeps: ProgrammeDeps = { store: new PrismaProgrammeStore(db), now: () => new Date() };

export type * from "./application/ports";
export { changeProgrammeStatus, createProgramme, deleteProgramme, updateProgramme } from "./application/commands";
export type { CreateProgrammeResult, DeleteProgrammeResult, ProgrammeStatusResult, UpdateProgrammeResult } from "./application/commands";
export {
  CURRENT_PROGRAMME_STATUSES,
  getProgramme,
  getProgrammeHistory,
  getProgrammeOverview,
  listProgrammes,
  PROGRAMMES_PAGE_SIZE,
} from "./application/queries";
export type { ProgrammeHistoryEntry, ProgrammeOverview, ProgrammeView } from "./application/queries";
