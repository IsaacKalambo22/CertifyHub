// Public contract of the enrolments module (safe for client components). Use cases are in ./server.
export {
  ACTIVE_ENROLMENT_STATUSES,
  acceptsEnrolments,
  actionsFor,
  ENROLMENT_ACTIONS,
  ENROLMENT_SOURCES,
  ENROLMENT_STATUSES,
  initialStaffStatus,
  isActiveEnrolment,
  isFinalEnrolment,
  MAX_BULK_ENROLMENT,
} from "./domain/enrolment";
export type { EnrolmentAction, EnrolmentSource, EnrolmentStatus } from "./domain/enrolment";
