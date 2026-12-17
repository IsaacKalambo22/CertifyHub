import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createParticipantRow, createProgrammeRow, createUser } from "./support/database";
import { signedIn } from "./support/session";

const letters = () => randomUUID().replace(/[^a-f]/g, "").padEnd(6, "x").slice(0, 6);

async function uploadCsv(page: Page, name: string, text: string) {
  await page.getByLabel("File", { exact: true }).setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(text, "utf8") });
  await page.getByRole("button", { name: "Upload and continue" }).click();
}

test("a registrar imports participants from a CSV: columns, review, run, result", async ({ browser }) => {
  const registrar = await createUser("registrar", ["REGISTRAR"]);
  const family = `Mwale${letters()}`;
  const { page } = await signedIn(browser, registrar);

  await page.goto("/admin/dashboard");
  await page.getByRole("link", { name: "Imports" }).first().click();
  await page.getByRole("link", { name: "New import" }).click();
  await expect(page.getByRole("radio", { name: /Participants/ })).toBeChecked();
  await uploadCsv(page, "new people.csv", `Given name,Surname,Email,Favourite colour\nAda,${family},ada-${family.toLowerCase()}@example.org,blue\nBen,,,green\nCleo,${family},,red\n`);

  await expect(page.getByRole("heading", { name: "new people.csv" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "1. Choose the columns" })).toBeVisible();
  await expect(page.getByLabel("Field for column Given name")).toHaveValue("firstName");
  await expect(page.getByLabel("Field for column Favourite colour")).toHaveValue("");
  await page.getByRole("button", { name: "Check rows" }).click();

  await expect(page.getByText("The rows were checked against the chosen columns.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "2. Review the rows" })).toBeVisible();
  await expect(page.getByText("Last name: Enter a last name")).toBeVisible();
  await expect(page.getByRole("link", { name: "Download rows with problems (CSV)" })).toBeVisible();
  await page.getByRole("button", { name: "Finish review" }).click();

  await expect(page.getByText("The import is ready to run.")).toBeVisible();
  await expect(page.getByText("2 new participants, 0 updates to existing participants.")).toBeVisible();
  await page.getByRole("button", { name: "Run import" }).click();

  await expect(page.getByText("The import has run. The results are below.")).toBeVisible();
  await expect(page.getByText("Completed with problems")).toBeVisible();
  const imported = page.getByRole("term").filter({ hasText: /^Imported$/ });
  await expect(imported.locator("xpath=following-sibling::dd")).toHaveText("2");

  await page.getByRole("link", { name: "View the record from row 2" }).click();
  await expect(page.getByRole("heading", { name: new RegExp(`Ada ${family}`) })).toBeVisible();
});

test("enrolments are imported into a programme from its enrol page, matched by participant number", async ({ browser }) => {
  const registrar = await createUser("registrar", ["REGISTRAR"]);
  const family = `Zulu${letters()}`;
  const [ada, ben] = await Promise.all(["Ada", "Ben"].map((first) => createParticipantRow(registrar, first, family)));
  const code = `IMP-${letters().toUpperCase()}`;
  const programmeId = await createProgrammeRow(registrar, code, "First Aid", "PUBLISHED", 10);
  const { page } = await signedIn(browser, registrar);

  await page.goto(`/admin/programmes/${programmeId}/enrol`);
  await page.getByRole("link", { name: "Import from a file" }).click();
  await expect(page.getByRole("radio", { name: /Enrolments/ })).toBeChecked();
  await expect(page.getByLabel("Programme", { exact: true })).toHaveValue(programmeId);
  await uploadCsv(page, "class.csv", `Participant number\n${ada.participantNumber}\n${ben.participantNumber}\nP-000000\n`);

  await page.getByRole("button", { name: "Check rows" }).click();
  await expect(page.getByText("No participant has this number")).toBeVisible();
  await page.getByRole("button", { name: "Finish review" }).click();
  await expect(page.getByText(`2 enrolments into ${code}.`)).toBeVisible();
  await page.getByRole("button", { name: "Run import" }).click();
  await expect(page.getByText("The import has run. The results are below.")).toBeVisible();

  await page.goto(`/admin/programmes/${programmeId}/enrolments`);
  await expect(page.getByText("2 enrolments ·")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Import" }).first()).toBeVisible();
});
