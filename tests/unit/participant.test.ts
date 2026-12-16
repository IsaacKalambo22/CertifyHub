import { describe, expect, it } from "vitest";
import { countryOptions } from "@/modules/participants";
import { listHref, parseListParams } from "@/modules/participants/actions/list-params";
import {
  canChangeParticipantStatus,
  formatParticipantNumber,
  matchingRules,
  normaliseName,
  participantSchema,
  rulesAffectedBy,
  searchText,
} from "@/modules/participants/domain/participant";

const schema = participantSchema("2026-12-15");
const parse = (over: object = {}) => schema.safeParse({ firstName: "Mary", lastName: "Banda", ...over });
const person = (over: object = {}) => ({ firstName: "Mary", lastName: "Banda", phone: null, dateOfBirth: null, ...over });

describe("participant fields", () => {
  it("need only a first and last name; blank and missing become null", () => {
    const empty = { middleName: null, email: null, phone: null, gender: null, dateOfBirth: null, nationality: null, address: null };
    expect(parse().data).toEqual({ firstName: "Mary", lastName: "Banda", ...empty });
    expect(parse(Object.fromEntries(Object.keys(empty).map((k) => [k, "  "]))).data).toMatchObject(empty);
    expect(parse({ lastName: " " }).error?.issues[0]).toMatchObject({ path: ["lastName"], message: "Enter a last name" });
  });

  it("normalise email and phone", () => {
    expect(parse({ email: " Mary.Banda@Example.ORG " }).data?.email).toBe("mary.banda@example.org");
    expect(parse({ phone: "+265 (0) 999-123.456" }).data?.phone).toBe("+2650999123456");
    expect(parse({ phone: "00265999123456" }).data?.phone).toBe("+265999123456");
  });

  it.each([
    ["email", "mary@"],
    ["phone", "12345"],
    ["phone", "call me"],
    ["gender", "female"],
    ["dateOfBirth", "2026-12-16"],
    ["dateOfBirth", "1899-12-31"],
    ["dateOfBirth", "2001-02-29"],
    ["dateOfBirth", "03/04/2001"],
    ["nationality", "XX"],
    ["address", "a\u0000b"],
    ["address", "x".repeat(501)],
    ["firstName", "M\u0007"],
  ])("refuse %s %j", (field, value) => {
    expect(parse({ [field]: value }).error?.issues[0].path).toEqual([field]);
  });

  it("keep line breaks in an address", () => {
    expect(parse({ address: "PO Box 1\r\nLilongwe" }).data?.address).toBe("PO Box 1\nLilongwe");
  });

  it("offer every country once, with a name", () => {
    const options = countryOptions();
    expect(options).toHaveLength(249);
    expect(options.find((c) => c.code === "MW")?.name).toBe("Malawi");
    expect(options.filter((c) => c.name === c.code)).toEqual([]);
  });
});

it("formats numbers with at least six digits", () => {
  expect([1, 999_999, 1_000_000].map(formatParticipantNumber)).toEqual(["P-000001", "P-999999", "P-1000000"]);
});

it("restores archived participants only to active", () => {
  expect(canChangeParticipantStatus("ARCHIVED", "ACTIVE")).toBe(true);
  expect(canChangeParticipantStatus("ARCHIVED", "INACTIVE")).toBe(false);
  expect(canChangeParticipantStatus("INACTIVE", "ARCHIVED")).toBe(true);
  expect(canChangeParticipantStatus("ACTIVE", "ACTIVE")).toBe(false);
});

describe("possible duplicates", () => {
  it("ignore case, accents, apostrophes and punctuation in names", () => {
    expect(normaliseName("  O’Brien-Núñez ")).toBe("obrien nunez");
    expect(normaliseName("李")).toBe("李");
    expect(normaliseName("!!")).toBe("!!");
  });

  it("need the name and the birth date, also when the names are swapped", () => {
    const dob = { dateOfBirth: "2000-01-02" };
    expect(matchingRules(person(dob), person({ ...dob, firstName: "MARY" }))).toEqual(["NAME_AND_DATE_OF_BIRTH"]);
    expect(matchingRules(person(dob), person({ ...dob, firstName: "Banda", lastName: "Mary" }))).toEqual(["NAME_AND_DATE_OF_BIRTH"]);
    expect(matchingRules(person(dob), person({ dateOfBirth: "2000-01-03" }))).toEqual([]);
    expect(matchingRules(person(), person())).toEqual([]); // a name alone is never enough
  });

  it("need the last name and the phone, with or without the country code", () => {
    const a = person({ firstName: "Grace", phone: "0999123456" });
    expect(matchingRules(a, person({ phone: "+265999123456" }))).toEqual(["LAST_NAME_AND_PHONE"]);
    expect(matchingRules(a, person({ phone: "+265999123457" }))).toEqual([]);
    expect(matchingRules(a, person({ lastName: "Phiri", phone: "0999123456" }))).toEqual([]);
  });

  it("are only re-checked for the fields an edit changed", () => {
    expect(rulesAffectedBy(["address", "email", "middleName"])).toEqual([]);
    expect(rulesAffectedBy(["phone"])).toEqual(["LAST_NAME_AND_PHONE"]);
    expect(rulesAffectedBy(["lastName"])).toEqual(["NAME_AND_DATE_OF_BIRTH", "LAST_NAME_AND_PHONE"]);
  });
});

it("indexes names, email and number for search, and nothing personal", () => {
  expect(searchText({ firstName: "Zoë", middleName: null, lastName: "O'Neil", email: "z@x.test" }, "P-000003")).toBe("zoe oneil z@x.test p-000003");
});

describe("directory URLs", () => {
  it("never carry the search term", () => {
    expect(parseListParams({ q: "Mary Banda", search: "1", status: "archived", email: "without", page: "3" })).toEqual({ searching: true, status: "archived", email: "without", page: 3 });
    expect(listHref({ searching: true, status: "archived", email: "without", page: 3 })).toBe("/admin/participants?search=1&status=archived&email=without&page=3");
  });

  it("ignore values that aren't offered", () => {
    expect(parseListParams({ status: "toString", email: ["with"], page: "-1" })).toEqual({ searching: false, status: "", email: "", page: 1 });
    expect(listHref(parseListParams({}))).toBe("/admin/participants");
  });
});
