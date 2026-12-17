import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { readUpload } from "@/modules/imports/infrastructure/files/read-upload";
import type { UploadedFile } from "@/modules/imports/server";
import { xlsx, zip } from "../support/xlsx";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const file = (name: string, bytes: Uint8Array | string, type = name.endsWith(".csv") ? "text/csv" : XLSX_TYPE): UploadedFile => {
  const data = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  return { name, type, size: data.length, bytes: data };
};
const problem = (f: UploadedFile) => {
  try {
    readUpload(f);
  } catch (error) {
    return (error as { problem?: string }).problem;
  }
  return "accepted";
};

describe("reading CSV uploads", () => {
  it("reads the header and rows, numbering rows as the file does and dropping empty trailing columns", () => {
    const text = "First name,Last name,,\r\nAna,Phiri,,\r\n,,,\r\nBen,Banda,,\r\n";
    const parsed = readUpload(file("people.csv", text));
    expect(parsed).toMatchObject({
      format: "CSV",
      headers: ["First name", "Last name"],
      rows: [
        { rowNumber: 2, cells: ["Ana", "Phiri"] },
        { rowNumber: 4, cells: ["Ben", "Banda"] },
      ],
      sha256: createHash("sha256").update(text).digest("hex"),
    });
  });

  it("names columns without a header by position", () => {
    expect(readUpload(file("p.csv", "First name,,Email\nAna,x,a@b.org")).headers).toEqual(["First name", "Column 2", "Email"]);
  });
});

describe("reading XLSX uploads", () => {
  it("reads shared and inline strings, numbers, booleans, and the saved value of formulas (never the formula)", () => {
    const book = xlsx([
      ["Name", "Born", "Score", "Flag", "Note"],
      ["Ana & Co", 32874, { xml: '<c r="$REF"><f>1+1</f><v>2</v></c>' }, { xml: '<c r="$REF" t="b"><v>1</v></c>' }, { xml: '<c r="$REF" t="inlineStr"><is><t>inline</t></is></c>' }],
      [null, null, null, null, null],
      ["Ben", null, { xml: '<c r="$REF" t="str"><f>HYPERLINK("http://evil")</f><v>click</v></c>' }, { xml: '<c r="$REF" t="e"><v>#N/A</v></c>' }, "x"],
    ]);
    const parsed = readUpload(file("people.xlsx", book));
    expect(parsed.headers).toEqual(["Name", "Born", "Score", "Flag", "Note"]);
    expect(parsed.rows).toEqual([
      { rowNumber: 2, cells: ["Ana & Co", "32874", "2", "TRUE", "inline"] },
      { rowNumber: 4, cells: ["Ben", "", "click", "", "x"] },
    ]);
    expect(parsed.date1904).toBe(false);
  });

  it("reports a workbook's 1904 date system and finds the sheet through the workbook's relationships", () => {
    const parsed = readUpload(file("p.xlsx", xlsx([["Born"], [1]], { date1904: true, sheetPath: "worksheets/data.xml" })));
    expect(parsed).toMatchObject({ date1904: true, rows: [{ cells: ["1"] }] });
  });

  it("refuses macro-enabled workbooks, even renamed", () => {
    const withMacro = xlsx([["a"], ["b"]], { extra: { "xl/vbaProject.bin": "binary" } });
    expect(problem(file("p.xlsx", withMacro))).toBe("macro_enabled");
    const declared = xlsx([["a"], ["b"]], { contentTypes: '<Types><Default ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/></Types>' });
    expect(problem(file("p.xlsx", declared))).toBe("macro_enabled");
  });

  it("stops a zip bomb while inflating", () => {
    const huge = `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${"A".repeat(40 * 1024 * 1024)}</t></is></c></row></sheetData></worksheet>`;
    const bomb = xlsx([["a"], ["b"]], { extra: { "xl/worksheets/sheet1.xml": huge } });
    expect(bomb.length).toBeLessThan(200_000);
    expect(problem(file("p.xlsx", bomb))).toBe("too_big_unzipped");
  });

  it("refuses a ZIP that isn't a workbook", () => {
    expect(problem(file("p.xlsx", zip({ "readme.txt": "hello" })))).toBe("wrong_type");
  });
});

describe("refusing uploads", () => {
  const csv = "First name\nAna";
  it.each([
    ["an executable renamed", file("tool.exe", "MZ..."), "wrong_type"],
    ["a declared type that isn't a spreadsheet", file("p.csv", csv, "application/pdf"), "wrong_type"],
    ["a ZIP named .csv", file("p.csv", zip({ a: "b" })), "wrong_type"],
    ["text named .xlsx", file("p.xlsx", csv), "wrong_type"],
    ["an empty file", file("p.csv", ""), "empty"],
    ["a header without rows", file("p.csv", "First name\n"), "no_rows"],
    ["more than 1,000 rows", file("p.csv", `First name\n${"Ana\n".repeat(1001)}`), "too_many_rows"],
    ["more than 50 columns", file("p.csv", `${Array.from({ length: 51 }, (_, i) => `c${i}`).join(",")}\n${"x,".repeat(50)}x`), "too_many_columns"],
    ["a file over 2 MB", file("p.csv", `First name\n${"x".repeat(2 * 1024 * 1024)}`), "too_large"],
  ])("refuses %s", (_, f, expected) => {
    expect(problem(f)).toBe(expected);
  });

  it("accepts exactly 1,000 rows, and an unknown declared type when the content checks out", () => {
    expect(problem(file("p.csv", `First name\n${"Ana\n".repeat(1000)}`))).toBe("accepted");
    expect(problem(file("p.csv", csv, ""))).toBe("accepted");
    expect(problem(file("p.xlsx", xlsx([["a"], ["b"]]), "application/octet-stream"))).toBe("accepted");
  });
});
