import "server-only";
import { FileRejectedError, MAX_COLUMNS, MAX_ROWS, MAX_UNZIPPED_BYTES } from "../../domain/limits";
import { ZipReader } from "./zip";

export type Sheet = {
  /** Rows by line number (1-based); each row's cells by column (0-based). Blank lines are left out. */
  rows: Array<{ line: number; cells: string[] }>;
  /** The workbook counts dates from 1904 (old Mac Excel) instead of 1900. */
  date1904: boolean;
};

/**
 * Reads the first worksheet of an XLSX file as text. Formulas are never
 * evaluated: a formula cell gives the value Excel last saved with it, as a
 * raw string. Number cells stay as written in the file (dates are day
 * numbers, which only a date field converts). Macro-enabled workbooks are
 * refused even when renamed to .xlsx.
 */
export function readXlsx(bytes: Uint8Array): Sheet {
  const zip = new ZipReader(bytes, MAX_UNZIPPED_BYTES);
  const contentTypes = zip.text("[Content_Types].xml");
  const workbook = zip.text("xl/workbook.xml");
  if (contentTypes === null || workbook === null) throw new FileRejectedError("wrong_type");
  if (/macroEnabled/i.test(contentTypes) || zip.names().some((n) => /vbaProject\.bin$/i.test(n))) {
    throw new FileRejectedError("macro_enabled");
  }

  const sheetPath = firstSheetPath(workbook, zip.text("xl/_rels/workbook.xml.rels"));
  const sheetXml = zip.text(sheetPath);
  if (sheetXml === null) throw new FileRejectedError("malformed");
  const shared = sharedStrings(zip.text("xl/sharedStrings.xml"));
  const date1904 = /<(?:\w+:)?workbookPr\b[^>]*\bdate1904="(?:1|true)"/.test(workbook);
  return { rows: sheetRows(sheetXml, shared), date1904 };
}

function firstSheetPath(workbook: string, rels: string | null): string {
  const sheet = /<(?:\w+:)?sheet\b([^>]*)\/?>/.exec(workbook);
  const relId = sheet && attr(sheet[1], "r:id");
  if (relId && rels) {
    for (const m of rels.matchAll(/<(?:\w+:)?Relationship\b([^>]*)\/?>/g)) {
      if (attr(m[1], "Id") !== relId) continue;
      const target = attr(m[1], "Target") ?? "";
      const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
      return normalisePath(path);
    }
  }
  return "xl/worksheets/sheet1.xml";
}

const normalisePath = (path: string) => {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
};

function sharedStrings(xml: string | null): string[] {
  if (xml === null) return [];
  const strings: string[] = [];
  for (const si of xml.matchAll(/<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>|<(?:\w+:)?si\b[^>]*\/>/g)) {
    strings.push(si[1] === undefined ? "" : textOf(si[1]));
  }
  return strings;
}

/** The text runs of a string item, without phonetic guides. */
function textOf(xml: string): string {
  const withoutPhonetic = xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "");
  let text = "";
  for (const t of withoutPhonetic.matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)) text += decodeXml(t[1]);
  return text;
}

function sheetRows(xml: string, shared: readonly string[]): Sheet["rows"] {
  const data = /<(?:\w+:)?sheetData\b[^>]*>([\s\S]*?)<\/(?:\w+:)?sheetData>/.exec(xml)?.[1] ?? "";
  const rows: Sheet["rows"] = [];
  let line = 0;
  for (const row of data.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const declared = Number(attr(row[1], "r"));
    line = Number.isInteger(declared) && declared > line ? declared : line + 1;
    const cells: string[] = [];
    let column = -1;
    for (const cell of (row[2] ?? "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = attr(cell[1], "r");
      column = ref ? columnIndex(ref) : column + 1;
      if (column < 0) throw new FileRejectedError("malformed");
      if (column >= MAX_COLUMNS) throw new FileRejectedError("too_many_columns");
      const value = cellValue(attr(cell[1], "t"), cell[2] ?? "", shared);
      if (value !== "") {
        while (cells.length < column) cells.push("");
        cells[column] = value;
      }
    }
    if (cells.some((c) => c.trim() !== "")) {
      rows.push({ line, cells });
      // The header plus the limit; one more is enough to know the file is too long.
      if (rows.length > MAX_ROWS + 1) throw new FileRejectedError("too_many_rows");
    }
  }
  return rows;
}

function cellValue(type: string | null, inner: string, shared: readonly string[]): string {
  if (type === "inlineStr") {
    const is = /<(?:\w+:)?is\b[^>]*>([\s\S]*?)<\/(?:\w+:)?is>/.exec(inner);
    return is ? textOf(is[1]) : "";
  }
  // <f> (the formula) is ignored; <v> is the value saved with the file.
  const v = /<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner);
  const raw = v ? decodeXml(v[1]) : "";
  switch (type) {
    case "s": {
      const index = Number(raw);
      return Number.isInteger(index) && index >= 0 && index < shared.length ? shared[index] : "";
    }
    case "b":
      return raw === "1" ? "TRUE" : raw === "0" ? "FALSE" : "";
    case "e":
      return ""; // #N/A, #REF! and the like: no value
    default:
      return raw;
  }
}

/** "AB12" → 27. */
function columnIndex(ref: string): number {
  const letters = /^([A-Z]{1,3})[0-9]*$/.exec(ref.toUpperCase())?.[1];
  if (!letters) return -1;
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function attr(attributes: string, name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  return m ? decodeXml(m[1] ?? m[2] ?? "") : null;
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/** XML entities, then OOXML's own `_x000D_` escapes for characters XML can't hold. */
function decodeXml(text: string): string {
  return text
    .replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (whole, name: string) => {
      if (name[0] === "#") {
        const code = name[1] === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      }
      return ENTITIES[name] ?? whole;
    })
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}
