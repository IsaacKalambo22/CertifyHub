import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createParticipantRow, createProgrammeRow, createUser } from "./support/database";
import { signedIn } from "./support/session";

const letters = () => randomUUID().replace(/[^a-f]/g, "").padEnd(6, "x").slice(0, 6);
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });

test("a registrar enrols several participants at once, up to the programme's capacity, and records a withdrawal", async ({ browser }) => {
  const registrar = await createUser("registrar", ["REGISTRAR"]);
  const family = `Phiri${letters()}`;
  const people = await Promise.all(["Ada", "Ben", "Cleo"].map((first) => createParticipantRow(registrar, first, family)));
  const code = `E2E-${letters().toUpperCase()}`;
  const programmeId = await createProgrammeRow(registrar, code, "Food Hygiene", "PUBLISHED", 2);
  const { page } = await signedIn(browser, registrar);

  await page.goto(`/admin/programmes/${programmeId}`);
  await expect(page.getByText("0 of 2 places taken, 2 left")).toBeVisible();
  await page.getByRole("link", { name: "Enrol participants" }).click();

  await field(page, "Find participants").fill(family);
  await page.getByRole("button", { name: "Search" }).click();
  for (const first of ["Ada", "Ben", "Cleo"]) await page.getByLabel(new RegExp(`${first} ${family}`)).check();
  await expect(page.getByText("Only 2 places left")).toBeVisible();
  expect(page.url()).not.toContain(family); // the search went by POST
  await page.getByRole("button", { name: "Enrol 3 participants" }).click();

  await expect(page.getByText("2 participants enrolled.")).toBeVisible();
  await expect(page.getByText(`${people[2].participantNumber}: no place left`)).toBeVisible();

  await page.getByRole("link", { name: "View enrolments" }).click();
  await expect(page.getByText("2 enrolments ·")).toBeVisible();
  await page.getByRole("link", { name: `Ada ${family}` }).locator("xpath=ancestor::tr").getByRole("link", { name: /^E-/ }).click();
  await expect(page.getByRole("heading", { name: /^Enrolment E-/ })).toBeVisible();

  await page.getByRole("button", { name: "Record withdrawal" }).click();
  await expect(page.getByText("Give a reason")).toBeVisible();
  await field(page, "Reason (record withdrawal)").fill("Moved to another town");
  await page.getByRole("button", { name: "Record withdrawal" }).click();
  await expect(page.getByText("The withdrawal is recorded.")).toBeVisible();
  await expect(page.getByText("Reason: Moved to another town")).toBeVisible();
  await expect(page.getByRole("button", { name: "Record withdrawal" })).toHaveCount(0);

  // The withdrawal freed a place: Cleo can now be enrolled.
  await page.goto(`/admin/programmes/${programmeId}/enrol`);
  await field(page, "Find participants").fill(`Cleo ${family}`);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByLabel(new RegExp(`Cleo ${family}`)).check();
  await page.getByRole("button", { name: "Enrol 1 participant" }).click();
  await expect(page.getByText("1 participant enrolled.")).toBeVisible();

  await page.goto(`/admin/participants/${people[0].id}`);
  await expect(page.getByRole("heading", { name: "Programmes" })).toBeVisible();
  await expect(page.getByText("Withdrawn", { exact: true })).toBeVisible();
});

test("starting a programme starts its enrolments; read-only staff see them without controls", async ({ browser }) => {
  const manager = await createUser("programme-manager", ["PROGRAMME_MANAGER"]);
  const reader = await createUser("results-officer", ["RESULTS_OFFICER"]);
  const person = await createParticipantRow(manager, "Dina", `Banda${letters()}`);
  const programmeId = await createProgrammeRow(manager, `E2E-${letters().toUpperCase()}`, "Forklift Safety", "PUBLISHED");

  const { page } = await signedIn(browser, manager);
  await page.goto(`/admin/programmes/${programmeId}/enrol`);
  await field(page, "Find participants").fill(person.participantNumber);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByLabel(/Dina/).check();
  await page.getByRole("button", { name: "Enrol 1 participant" }).click();
  await expect(page.getByText("1 participant enrolled.")).toBeVisible();

  await page.goto(`/admin/programmes/${programmeId}`);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Start programme" }).click();
  await expect(page.getByText("1 enrolled participant started with it.")).toBeVisible();

  const other = await signedIn(browser, reader);
  await other.page.goto(`/admin/programmes/${programmeId}/enrolments`);
  await expect(other.page.getByText("In progress", { exact: true }).last()).toBeVisible();
  await expect(other.page.getByRole("link", { name: "Enrol participants" })).toHaveCount(0);
  await other.page.getByRole("link", { name: /^E-/ }).click();
  await expect(other.page.getByRole("heading", { name: "Change status" })).toHaveCount(0);
  await expect(other.page.getByText("The programme started.")).toBeVisible();
  expect((await other.page.goto(`/admin/programmes/${programmeId}/enrol`))?.status()).toBe(403);
});
