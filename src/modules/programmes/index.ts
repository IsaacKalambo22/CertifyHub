// Public contract of the programmes module (safe for client components). Use cases are in ./server.
export {
  CODE_MAX,
  DELIVERY_MODES,
  EARLIEST_DATE,
  GRADING_FIELDS,
  GRADING_MODES,
  isCodeLocked,
  isDeletable,
  isEditable,
  LATEST_DATE,
  nextAction,
  PROGRAMME_ACTIONS,
  PROGRAMME_FIELDS,
  PROGRAMME_STATUSES,
} from "./domain/programme";
export type { DeliveryMode, GradingMode, ProgrammeAction, ProgrammeField, ProgrammeStatus, ProgrammeValues } from "./domain/programme";
