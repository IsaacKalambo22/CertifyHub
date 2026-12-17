/** Upload limits (docs/SECURITY.md §5, approved for M3). */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** Data rows, not counting the header. */
export const MAX_ROWS = 1000;
export const MAX_COLUMNS = 50;
/** Longer cells are cut to this length when staged; no field accepts more. */
export const MAX_CELL_LENGTH = 1000;
/** XLSX only: the most a file may expand to when unzipped, all parts together. */
export const MAX_UNZIPPED_BYTES = 32 * 1024 * 1024;
/** Rows committed per transaction. */
export const CHUNK_SIZE = 200;
/** Staged cell values are cleared this long after upload; statuses, errors and totals stay. */
export const STAGED_DATA_DAYS = 180;

export const IMPORT_FORMATS = ["CSV", "XLSX"] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];

/** Why a file was refused before anything was stored. */
export type FileProblem =
  | "missing"
  | "empty"
  | "too_large"
  | "wrong_type"
  | "not_utf8"
  | "malformed"
  | "macro_enabled"
  | "too_big_unzipped"
  | "no_header"
  | "no_rows"
  | "too_many_rows"
  | "too_many_columns";

export class FileRejectedError extends Error {
  constructor(readonly problem: FileProblem) {
    super(`File rejected: ${problem}`);
    this.name = "FileRejectedError";
  }
}
