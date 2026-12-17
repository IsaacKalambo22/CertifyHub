import "server-only";
import { db } from "@/infrastructure/database/client";
import type { ImportDeps } from "./application/ports";
import { readUpload } from "./infrastructure/files/read-upload";
import { PrismaImportStore } from "./infrastructure/import-store";

/** Server-only entry point of the imports module: wired dependencies and use cases. */
export const importDeps: ImportDeps = { store: new PrismaImportStore(db), now: () => new Date(), readFile: readUpload };

export type * from "./application/ports";
export {
  cancelImport,
  markImportReady,
  purgeExpiredImportData,
  reopenImportReview,
  runImport,
  saveMapping,
  setRowActions,
  STALE_RUN_MS,
  uploadImport,
} from "./application/commands";
export type { CancelResult, MappingResult, ReadyResult, ReopenResult, RowActionsResult, RunResult, UploadResult } from "./application/commands";
export {
  getImport,
  importProblemReport,
  importTemplate,
  IMPORT_ROWS_PAGE_SIZE,
  IMPORTS_PAGE_SIZE,
  listImportRows,
  listImports,
} from "./application/queries";
export type { ImportList, ImportRowView, ImportView } from "./application/queries";
