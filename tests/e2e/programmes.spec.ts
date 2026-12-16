import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createUser } from "./support/database";
import { signedIn } from "./support/session";

/** Next.js keeps visited pages hidden in the document, so a label can also exist on a page no one sees. */
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });

async function confirm(page: Page, button: string, dialogAction: string) {
  await page.getByRole("button", { name: button, exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: dialogAction }).click();
}

test("a programme manager creates, completes the grading of, publishes and starts a programme", async ({ browser }) => {
  const manager = await createUser("programme-manager", ["PROGRAMME_MANAGER"]);
  const { page } = await signedIn(browser, manager);
  const code = `E2E-${randomUUID().slice(0, 6).toUpperCase()}`;

  await page.getByRole("navigation", { name: "Administration" }).getByRole("link", { name: "Programmes" }).click();
  await page.getByRole("link", { name: "Add programme" }).click();
  await field(page, "Code").fill(code.toLowerCase());
  await field(page, "Delivery mode").selectOption("BLENDED");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByText("Enter a title")).toBeVisible();
  await expect(field(page, "Code")).toHaveValue(code.toLowerCase()); // a rejected form keeps what was typed
  await expect(field(page, "Delivery mode")).toHaveValue("BLENDED");

  await field(page, "Title").fill("First Aid at Work");
  await field(page, "Start date").fill("2027-03-01");
  await field(page, "End date").fill("2027-03-05");
  await field(page, "Minimum score").fill("0");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByText("Draft created.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "First Aid at Work" })).toBeVisible();
  await expect(page.getByText(code, { exact: true })).toBeVisible();
  await expect(page.getByText("The grading is incomplete.")).toBeVisible();

  // Publishing waits for complete grading.
  await confirm(page, "Publish", "Publish programme");
  await expect(page.getByText("Complete the grading first")).toBeVisible();

  await page.getByRole("link", { name: "Edit" }).click();
  await field(page, "Maximum score").fill("100");
  await field(page, "Passing score").fill("50");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Changes saved.")).toBeVisible();

  await confirm(page, "Publish", "Publish programme");
  await expect(page.getByText("The programme is published.")).toBeVisible();
  await expect(page.getByText("Published", { exact: true }).first()).toBeVisible();

  // Once published, the code is fixed.
  await page.getByRole("link", { name: "Edit" }).click();
  await expect(field(page, "Code")).toHaveAttribute("readonly", "");
  await page.getByRole("link", { name: "Cancel" }).click();

  await confirm(page, "Start", "Start programme");
  await expect(page.getByText("The programme has started.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);

  await page.goto(`/admin/programmes?q=${code}&status=in_progress`);
  await expect(page.getByText("1 programme ·")).toBeVisible();
});

test("a registrar can look at programmes but not change them", async ({ browser }) => {
  const manager = await createUser("programme-owner", ["PROGRAMME_MANAGER"]);
  const registrar = await createUser("registrar", ["REGISTRAR"]);
  const code = `E2E-${randomUUID().slice(0, 6).toUpperCase()}`;

  const owner = await signedIn(browser, manager);
  await owner.page.goto("/admin/programmes/new");
  await field(owner.page, "Code").fill(code);
  await field(owner.page, "Title").fill("Fire Safety");
  await field(owner.page, "Delivery mode").selectOption("ONLINE");
  await field(owner.page, "Grading mode").selectOption("PASS_FAIL");
  await owner.page.getByRole("button", { name: "Create draft" }).click();
  await expect(owner.page.getByText("Draft created.")).toBeVisible();
  const detail = new URL(owner.page.url()).pathname;

  const { page } = await signedIn(browser, registrar);
  await page.goto(detail);
  await expect(page.getByRole("heading", { name: "Fire Safety" })).toBeVisible();
  await expect(page.getByText("Each result is recorded as pass or fail.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Add programme" })).toHaveCount(0);

  const edit = await page.goto(`${detail}/edit`);
  expect(edit?.status()).toBe(403);
});
