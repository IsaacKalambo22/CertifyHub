import "server-only";
import { db } from "@/infrastructure/database/client";
import type { EnrolmentDeps } from "./application/ports";
import { PrismaEnrolmentStore } from "./infrastructure/enrolment-store";

/** Server-only entry point of the enrolments module: wired dependencies and use cases. */
export const enrolmentDeps: EnrolmentDeps = { store: new PrismaEnrolmentStore(db), now: () => new Date() };
/** For modules that enrol inside their own transaction (imports). */
export { PrismaEnrolmentRepository } from "./infrastructure/prisma-enrolments";

export type * from "./application/ports";
export { changeEnrolmentStatus, enrolParticipants } from "./application/commands";
export type { EnrolmentStatusResult, EnrolResult, SkipReason } from "./application/commands";
export {
  enrolledAmong,
  ENROLMENTS_PAGE_SIZE,
  getEnrolment,
  getEnrolmentOverview,
  getProgrammeEnrolmentSummary,
  listParticipantEnrolments,
  listProgrammeEnrolments,
} from "./application/queries";
export type { EnrolmentOverview, ProgrammeEnrolmentSummary } from "./application/queries";
