import type { ImportType } from "../../domain/import";
import type { ImportDefinition } from "../ports";
import { enrolmentImport } from "./enrolments";
import { participantImport } from "./participants";

/** The import types the engine runs (ADR-007). Results join in M4. */
export const IMPORT_DEFINITIONS: Record<ImportType, ImportDefinition> = {
  PARTICIPANTS: participantImport,
  ENROLMENTS: enrolmentImport,
};

export const definitionFor = (type: ImportType): ImportDefinition => IMPORT_DEFINITIONS[type];
