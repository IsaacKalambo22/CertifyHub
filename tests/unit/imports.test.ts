import { describe, expect, it } from "vitest";
import { csvCell, csvLine, decodeCsvBytes, parseCsv } from "@/modules/imports/domain/csv";
import { parseEnrolmentRow } from "@/modules/imports/domain/enrolment-rows";
import {
  actionsForMatch,
  finalStatus,
  importTypesFor,
  mappedValues,
  mappingProblems,
  sanitiseFileName,
  suggestMapping,
} from "@/modules/imports/domain/import";
import { FileRejectedError } from "@/modules/imports/domain/limits";
import { importDate, parseParticipantRow, PARTICIPANT_IMPORT_FIELDS } from "@/modules/imports/domain/participant-rows";
import { ENROLMENT_IMPORT_FIELDS, ENROLMENT_IDENTIFIERS } from "@/modules/imports/domain/enrolment-rows";

const TODAY = "2026-12-16";

describe("CSV reading", () => {
  it("reads quoted fields, doubled quotes and line breaks inside quotes", () => {
    expect(parseCsv('name,note\r\n"Banda, Chikondi","said ""hi""\nthen left"\r\n')).toEqual([
      ["name", "note"],
      ["Banda, Chikondi", 'said "hi"\nthen left'],
    ]);
  });

  it("drops a byte-order mark and accepts LF, CR and a missing final line break", () => {
    expect(parseCsv("\uFEFFa,b\nc,d\re,f")).toEqual([["a", "b"], ["c", "d"], ["e", "f"]]);
  });

  it("uses semicolons or tabs when the header has more of them than commas", () => {
    expect(parseCsv("first;last\nAna;Phiri, Jr")).toEqual([["first", "last"], ["Ana", "Phiri, Jr"]]);
    expect(parseCsv("first\tlast\nAna\tPhiri")).toEqual([["first", "last"], ["Ana", "Phiri"]]);
  });

  it("refuses an unterminated quote", () => {
    expect(() => parseCsv('a,b\n"open,1')).toThrow(FileRejectedError);
  });

  it("keeps formulas as text and never evaluates them", () => {
    expect(parseCsv('first\n=HYPERLINK("http://x","y")')[1][0]).toBe('=HYPERLINK("http://x"');
  });

  it("refuses binary content and text that isn't UTF-8", () => {
    expect(() => decodeCsvBytes(new Uint8Array([0x61, 0x00, 0x62]))).toThrow(expect.objectContaining({ problem: "wrong_type" }));
    expect(() => decodeCsvBytes(new Uint8Array([0x61, 0xff, 0x62]))).toThrow(expect.objectContaining({ problem: "not_utf8" }));
    expect(decodeCsvBytes(new TextEncoder().encode("Núñez"))).toBe("Núñez");
  });
});

describe("CSV writing", () => {
  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"])("neutralises %j as a formula", (value) => {
    expect(csvCell(value).replace(/^"|"$/g, "").startsWith("'")).toBe(true);
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(csvLine(["a,b", 'say "x"', "two\nlines", 7, null])).toBe('"a,b","say ""x""","two\nlines",7,');
  });
});

describe("column mapping", () => {
  it("matches headers by name, label or alias, ignoring case and punctuation, each field once", () => {
    expect(suggestMapping(["First Name", "SURNAME", "e-mail", "DOB", "Notes", "first_name"], PARTICIPANT_IMPORT_FIELDS)).toEqual([
      "firstName",
      "lastName",
      "email",
      "dateOfBirth",
      null,
      null,
    ]);
  });

  it("reports missing required fields, fields used twice and unknown fields", () => {
    expect(mappingProblems(["firstName", "firstName", "nope", null], PARTICIPANT_IMPORT_FIELDS)).toEqual([
      { kind: "used_twice", field: "firstName" },
      { kind: "unknown_field", column: 2 },
      { kind: "missing", field: "lastName" },
    ]);
    expect(mappingProblems(["firstName", "lastName"], PARTICIPANT_IMPORT_FIELDS)).toEqual([]);
  });

  it("needs a participant number or an email for enrolments", () => {
    expect(mappingProblems([null], ENROLMENT_IMPORT_FIELDS, ENROLMENT_IDENTIFIERS)).toEqual([{ kind: "missing", field: "participantNumber|email" }]);
    expect(mappingProblems(["email"], ENROLMENT_IMPORT_FIELDS, ENROLMENT_IDENTIFIERS)).toEqual([]);
  });

  it("takes mapped cells only, trimmed, without control characters, blanks left out", () => {
    expect(mappedValues([" Ana\u0007 ", "", "x", "line\nbreak"], ["firstName", "middleName", null, "address"])).toEqual({
      firstName: "Ana",
      address: "line\nbreak",
    });
  });
});

describe("participant rows", () => {
  it("accepts common spellings of gender, country names and dates", () => {
    const row = parseParticipantRow(
      { firstName: "Ana", lastName: "Phiri", gender: "f", nationality: "malawi", dateOfBirth: "1990/5/1", email: " ANA@Example.org " },
      TODAY,
      null,
    );
    expect(row).toEqual({
      ok: true,
      values: expect.objectContaining({ gender: "FEMALE", nationality: "MW", dateOfBirth: "1990-05-01", email: "ana@example.org", middleName: null }),
    });
  });

  it("reports each field once, without the rejected value", () => {
    const row = parseParticipantRow({ firstName: "", lastName: "Phiri", gender: "unknown", dateOfBirth: "01/05/1990", email: "nope" }, TODAY, null);
    expect(row.ok).toBe(false);
    if (row.ok) return;
    expect(row.errors.map((e) => e.field)).toEqual(["firstName", "email", "gender", "dateOfBirth"]);
    expect(JSON.stringify(row.errors)).not.toMatch(/unknown|01\/05|nope/);
  });

  it("refuses birth dates in the future", () => {
    expect(parseParticipantRow({ firstName: "A", lastName: "B", dateOfBirth: "2030-01-01" }, TODAY, null).ok).toBe(false);
  });
});

describe("dates", () => {
  it("converts Excel day numbers from XLSX files only", () => {
    expect(importDate("32874", { date1904: false })).toBe("1990-01-01");
    expect(importDate("31412", { date1904: true })).toBe("1990-01-01");
    expect(importDate("1", { date1904: false })).toBe("1900-01-01");
    expect(importDate("61", { date1904: false })).toBe("1900-03-01");
    expect(importDate("32874", null)).toBe("32874");
  });

  it("leaves day-first and month-first dates alone, so they fail validation", () => {
    expect(importDate("03/04/1990", null)).toBe("03/04/1990");
    expect(importDate("1990-03-04T00:00:00Z", null)).toBe("1990-03-04");
  });
});

describe("enrolment rows", () => {
  it("needs a well-formed participant number or email", () => {
    expect(parseEnrolmentRow({ participantNumber: " p-000012 " })).toEqual({ ok: true, key: { participantNumber: "P-000012", email: null } });
    expect(parseEnrolmentRow({ email: "A@B.org" })).toEqual({ ok: true, key: { participantNumber: null, email: "a@b.org" } });
    expect(parseEnrolmentRow({})).toMatchObject({ ok: false, errors: [{ field: null }] });
    expect(parseEnrolmentRow({ participantNumber: "12" })).toMatchObject({ ok: false, errors: [{ field: "participantNumber" }] });
  });
});

describe("batches", () => {
  it("offers only the decisions that make sense for each kind of duplicate", () => {
    expect(actionsForMatch("EMAIL")).toEqual(["SKIP", "UPDATE"]);
    expect(actionsForMatch("POSSIBLE")).toEqual(["SKIP", "CREATE"]);
    expect(actionsForMatch("ENROLLED")).toEqual(["SKIP"]);
  });

  it("ends with problems when any row failed or was rejected, and fails when nothing was saved", () => {
    expect(finalStatus({ committed: 3, skipped: 1, failed: 0, rejected: 0 })).toBe("COMPLETED");
    expect(finalStatus({ committed: 3, skipped: 0, failed: 0, rejected: 2 })).toBe("COMPLETED_WITH_ERRORS");
    expect(finalStatus({ committed: 0, skipped: 0, failed: 2, rejected: 0 })).toBe("FAILED");
  });

  it("keeps only the file's own name, without folders or control characters", () => {
    expect(sanitiseFileName("C:\\Users\\x\\people\u202e.csv")).toBe("people.csv");
    expect(sanitiseFileName(`${"a".repeat(300)}.xlsx`)).toHaveLength(255);
    expect(sanitiseFileName(`${"a".repeat(300)}.xlsx`).endsWith(".xlsx")).toBe(true);
  });

  it("offers each import type only with all its permissions", () => {
    expect(importTypesFor(new Set(["participants.import", "participants.read"]))).toEqual(["PARTICIPANTS"]);
    expect(importTypesFor(new Set(["enrolments.manage", "participants.read"]))).toEqual([]);
    expect(importTypesFor(new Set(["enrolments.manage", "participants.read", "programmes.read"]))).toEqual(["ENROLMENTS"]);
  });
});
