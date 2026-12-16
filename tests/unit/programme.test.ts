import { describe, expect, it } from "vitest";
import { describeActivity } from "@/components/admin/activity-text";
import { AuditMetadataError, parseAuditChange, parseAuditMetadata } from "@/modules/audit/domain/events";
import { parseProgrammeListParams, programmeListHref } from "@/modules/programmes/actions/list-params";
import {
  gradingGaps,
  isCodeLocked,
  isDeletable,
  isEditable,
  nextAction,
  PROGRAMME_ACTIONS,
  PROGRAMME_STATUSES,
  programmeSchema,
} from "@/modules/programmes/domain/programme";

const base = { code: "fa-2027-01", title: "First Aid", deliveryMode: "IN_PERSON", gradingMode: "NUMERICAL" };
const parse = (over: object = {}) => programmeSchema.safeParse({ ...base, ...over });
const errorsOf = (over: object) => {
  const result = parse(over);
  return result.success ? {} : result.error.flatten().fieldErrors;
};

describe("programme fields", () => {
  it("need a code, title, delivery mode and grading mode; the rest may be empty", () => {
    expect(parse().data).toEqual({
      code: "FA-2027-01",
      title: "First Aid",
      description: null,
      provider: null,
      startDate: null,
      endDate: null,
      registrationDeadline: null,
      capacity: null,
      deliveryMode: "IN_PERSON",
      location: null,
      selfEnrolmentEnabled: false,
      certificateValidityMonths: null,
      gradingMode: "NUMERICAL",
      minimumScore: null,
      maximumScore: null,
      passingScore: null,
      decimalPlaces: 0,
    });
    expect(Object.keys(programmeSchema.safeParse({}).error!.flatten().fieldErrors).sort()).toEqual(["code", "deliveryMode", "gradingMode", "title"]);
  });

  it("read form text: numbers, checkbox and blanks", () => {
    const data = parse({ capacity: " 30 ", certificateValidityMonths: "24", selfEnrolmentEnabled: "on", location: "  ", minimumScore: "0", maximumScore: "100", passingScore: "50" }).data;
    expect(data).toMatchObject({ capacity: 30, certificateValidityMonths: 24, selfEnrolmentEnabled: true, location: null, minimumScore: 0, maximumScore: 100, passingScore: 50 });
    expect(parse({ capacity: 30, minimumScore: 0 }).data).toMatchObject({ capacity: 30, minimumScore: 0 });
  });

  it.each([
    ["code", "A"],
    ["code", "-AB"],
    ["code", "AB CD"],
    ["code", "ÄB"],
    ["code", "A".repeat(21)],
    ["title", " "],
    ["title", "x".repeat(201)],
    ["title", "Bad\u0000title"],
    ["deliveryMode", "in_person"],
    ["gradingMode", "LETTER"],
    ["startDate", "2027-02-30"],
    ["startDate", "1999-12-31"],
    ["capacity", "0"],
    ["capacity", "2.5"],
    ["capacity", "100001"],
    ["certificateValidityMonths", "601"],
    ["minimumScore", "-1"],
    ["minimumScore", "1e3"],
    ["minimumScore", "100000"],
    ["decimalPlaces", "3"],
  ])("reject %s = %j", (field, value) => {
    expect(errorsOf({ [field]: value })).toHaveProperty(field);
  });

  it("keep dates in order", () => {
    expect(errorsOf({ startDate: "2027-03-01", endDate: "2027-02-28" })).toHaveProperty("endDate");
    expect(errorsOf({ endDate: "2027-03-01", registrationDeadline: "2027-03-02" })).toHaveProperty("registrationDeadline");
    expect(parse({ startDate: "2027-03-01", endDate: "2027-03-01", registrationDeadline: "2027-03-01" }).success).toBe(true);
    // Registration may close after the start: late joiners are common.
    expect(parse({ startDate: "2027-03-01", endDate: "2027-03-10", registrationDeadline: "2027-03-05" }).success).toBe(true);
  });

  it("keep numerical scores consistent with each other and with the decimal places", () => {
    const scores = (min: string, max: string, pass: string, decimalPlaces = "0") => ({ minimumScore: min, maximumScore: max, passingScore: pass, decimalPlaces });
    expect(parse(scores("0", "100", "50")).success).toBe(true);
    expect(parse(scores("0", "100", "0")).success).toBe(true);
    expect(parse(scores("0", "100", "100")).success).toBe(true);
    expect(errorsOf(scores("50", "50", "50"))).toHaveProperty("maximumScore");
    expect(errorsOf(scores("0", "100", "101"))).toHaveProperty("passingScore");
    expect(errorsOf(scores("10", "100", "5"))).toHaveProperty("passingScore");
    expect(errorsOf(scores("0", "100", "49.5"))).toHaveProperty("passingScore");
    expect(parse(scores("0", "100", "49.5", "1")).data?.passingScore).toBe(49.5);
    expect(errorsOf(scores("0", "100", "49.55", "1"))).toHaveProperty("passingScore");
    // A draft may hold part of it, as long as what's there fits.
    expect(parse({ passingScore: "50" }).success).toBe(true);
    expect(errorsOf({ minimumScore: "60", passingScore: "50" })).toHaveProperty("passingScore");
  });

  it("drop scores for pass/fail grading", () => {
    expect(parse({ gradingMode: "PASS_FAIL", minimumScore: "0", maximumScore: "abc", decimalPlaces: "2" }).data).toMatchObject({
      minimumScore: null,
      maximumScore: null,
      passingScore: null,
      decimalPlaces: 0,
    });
  });

  it("report what publishing still needs", () => {
    const v = { gradingMode: "NUMERICAL" as const, minimumScore: 0, maximumScore: null, passingScore: null };
    expect(Object.keys(gradingGaps(v))).toEqual(["maximumScore", "passingScore"]);
    expect(gradingGaps({ ...v, maximumScore: 100, passingScore: 50 })).toEqual({});
    expect(gradingGaps({ ...v, gradingMode: "PASS_FAIL" })).toEqual({});
  });
});

describe("programme lifecycle", () => {
  it("moves one step forward at a time and never back", () => {
    const path = [];
    for (let status: (typeof PROGRAMME_STATUSES)[number] = "DRAFT", action = nextAction(status); action; action = nextAction(status)) {
      path.push(action);
      status = PROGRAMME_ACTIONS[action].to;
    }
    expect(path).toEqual(["publish", "start", "complete", "archive"]);
    expect(nextAction("ARCHIVED")).toBeNull();
  });

  it("needs programmes.publish only to publish", () => {
    expect(Object.entries(PROGRAMME_ACTIONS).map(([a, s]) => [a, s.permission])).toEqual([
      ["publish", "programmes.publish"],
      ["start", "programmes.update"],
      ["complete", "programmes.update"],
      ["archive", "programmes.update"],
    ]);
  });

  it.each([
    ["DRAFT", true, false, true],
    ["PUBLISHED", true, true, true],
    ["IN_PROGRESS", true, true, false],
    ["COMPLETED", false, true, false],
    ["ARCHIVED", false, true, false],
  ] as const)("%s: editable %s, code locked %s, deletable %s", (status, editable, locked, deletable) => {
    expect([isEditable(status), isCodeLocked(status), isDeletable(status)]).toEqual([editable, locked, deletable]);
  });
});

describe("programme list parameters", () => {
  it("keep only known filters and round-trip through the URL", () => {
    const params = parseProgrammeListParams({ q: "  First\u0007 aid ", status: "in_progress", page: "3" });
    expect(params).toEqual({ q: "First  aid", status: "in_progress", page: 3 });
    expect(programmeListHref(params)).toBe("/admin/programmes?q=First++aid&status=in_progress&page=3");
    expect(parseProgrammeListParams({ status: "toString", page: "-1", q: ["a"] })).toEqual({ q: "", status: "", page: 1 });
    expect(programmeListHref({ q: "", status: "", page: 1 })).toBe("/admin/programmes");
  });
});

describe("programme activity and audit", () => {
  const ann = { id: "a", name: "Ann Admin", email: "ann@x.test" };
  const text = (action: string, metadata: Record<string, unknown>, subject: { kind: "programme"; id: string; code: string } | null) =>
    describeActivity({ action, metadata, actor: ann, subject, entityType: "Programme", entityId: "p" }, (k) => k);

  it("name programmes by code, also once deleted", () => {
    const subject = { kind: "programme" as const, id: "p", code: "FA-01" };
    expect(text("programme.created", { code: "FA-01" }, subject)).toBe("Ann Admin created programme FA-01");
    expect(text("programme.status_changed", { from: "DRAFT", to: "PUBLISHED" }, subject)).toBe("Ann Admin published programme FA-01");
    expect(text("programme.status_changed", { from: "PUBLISHED", to: "IN_PROGRESS" }, subject)).toBe("Ann Admin started programme FA-01");
    expect(text("programme.deleted", { code: "FA-01" }, null)).toBe("Ann Admin deleted programme FA-01");
    expect(text("programme.updated", { fields: ["title"] }, null)).toBe("Ann Admin edited a deleted programme");
  });

  it("allow only declared metadata and values", () => {
    expect(parseAuditMetadata("programme.created", { code: "FA-01" })).toEqual({ code: "FA-01" });
    expect(() => parseAuditMetadata("programme.created", { code: "fa 01" })).toThrow(AuditMetadataError);
    expect(() => parseAuditMetadata("programme.updated", { fields: ["title"], title: "x" })).toThrow(AuditMetadataError);
    expect(() => parseAuditMetadata("programme.status_changed", { from: "DRAFT", to: "CANCELLED" })).toThrow(AuditMetadataError);
    expect(parseAuditChange("programme.updated", "after", { capacity: null, minimumScore: 49.5, selfEnrolmentEnabled: true })).toEqual({
      capacity: null,
      minimumScore: 49.5,
      selfEnrolmentEnabled: true,
    });
    expect(() => parseAuditChange("programme.updated", "after", { status: "ARCHIVED" })).toThrow(AuditMetadataError);
    expect(() => parseAuditChange("programme.deleted", "before", { code: "FA-01" })).toThrow(AuditMetadataError);
  });
});
