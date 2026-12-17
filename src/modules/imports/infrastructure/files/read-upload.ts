import "server-only";
import { createHash } from "node:crypto";
import { decodeCsvBytes, parseCsv } from "../../domain/csv";
import {
  FileRejectedError,
  MAX_CELL_LENGTH,
  MAX_COLUMNS,
  MAX_FILE_BYTES,
  MAX_ROWS,
  type ImportFormat,
} from "../../domain/limits";
import type { ParsedFile, UploadedFile } from "../../application/ports";
import { readXlsx } from "./xlsx";
import { isZip } from "./zip";

/**
 * What a browser may report for each format. The type is the sender's claim,
 * so it only rules files out; the bytes decide. Empty and
 * application/octet-stream are accepted because browsers send them for files
 * they don't recognise.
 */
const MIME_TYPES: Record<ImportFormat, readonly string[]> = {
  CSV: ["text/csv", "text/plain", "application/csv", "text/x-csv", "application/x-csv", "text/comma-separated-values", "application/vnd.ms-excel"],
  XLSX: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/zip", "application/x-zip-compressed"],
};
const UNKNOWN_TYPES = ["", "application/octet-stream"];

/**
 * Checks an upload (extension, declared type, size, content signature) and
 * reads its first sheet. Throws FileRejectedError; nothing is kept on disk.
 */
export function readUpload(file: UploadedFile): ParsedFile {
  if (file.size === 0 || file.bytes.length === 0) throw new FileRejectedError("empty");
  if (file.size > MAX_FILE_BYTES || file.bytes.length > MAX_FILE_BYTES) throw new FileRejectedError("too_large");

  const extension = /\.([A-Za-z0-9]+)$/.exec(file.name)?.[1]?.toLowerCase();
  const format: ImportFormat | null = extension === "csv" ? "CSV" : extension === "xlsx" ? "XLSX" : null;
  if (!format) throw new FileRejectedError("wrong_type");
  const mime = file.type.split(";")[0].trim().toLowerCase();
  if (!MIME_TYPES[format].includes(mime) && !UNKNOWN_TYPES.includes(mime)) throw new FileRejectedError("wrong_type");

  let lines: Array<{ line: number; cells: string[] }>;
  let date1904 = false;
  if (format === "XLSX") {
    if (!isZip(file.bytes)) throw new FileRejectedError("wrong_type");
    const sheet = readXlsx(file.bytes);
    lines = sheet.rows;
    date1904 = sheet.date1904;
  } else {
    if (isZip(file.bytes)) throw new FileRejectedError("wrong_type");
    lines = parseCsv(decodeCsvBytes(file.bytes))
      .map((cells, i) => ({ line: i + 1, cells }))
      .filter((r) => r.cells.some((c) => c.trim() !== ""));
  }

  const [header, ...rows] = lines;
  if (!header) throw new FileRejectedError("no_header");
  if (rows.length === 0) throw new FileRejectedError("no_rows");
  if (rows.length > MAX_ROWS) throw new FileRejectedError("too_many_rows");
  const width = Math.max(header.cells.length, ...rows.map((r) => r.cells.length));
  if (width > MAX_COLUMNS) throw new FileRejectedError("too_many_columns");

  // Trailing columns without a header and without any value are dropped.
  let columns = width;
  while (columns > 0 && clean(header.cells[columns - 1] ?? "") === "" && rows.every((r) => clean(r.cells[columns - 1] ?? "") === "")) {
    columns -= 1;
  }
  const headers = Array.from({ length: columns }, (_, i) => clean(header.cells[i] ?? "").slice(0, 100) || `Column ${i + 1}`);

  return {
    format,
    sha256: createHash("sha256").update(file.bytes).digest("hex"),
    headers,
    rows: rows.map((r) => ({
      // The row as the spreadsheet numbers it (CSV: the record), so staff can find it. Always after the header, so ≥ 2.
      rowNumber: r.line,
      cells: Array.from({ length: columns }, (_, i) => (r.cells[i] ?? "").slice(0, MAX_CELL_LENGTH)),
    })),
    date1904,
  };
}

/** Header text: control characters and surrounding space removed. */
const clean = (value: string) => value.replace(/\p{Cc}/gu, " ").trim();
