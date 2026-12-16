import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createUser, withTestDatabase } from "./support/database";
import { signedIn } from "./support/session";

/** Next.js keeps visited pages hidden in the document, so a label can also exist on a page no one sees. */
const field = (page: Page, label: string) => page.getByLabel(label).filter({ visible: true });
const letters = () => randomUUID().replace(/[^a-f]/g, "").padEnd(6, "x").slice(0, 6);

test("a registrar adds, finds, edits and archives a participant", async ({ browser }) => {
  const { page } = await signedIn(browser, await createUser("registrar", ["REGISTRAR"]));
  const lastName = `Banda${letters()}`;
  const email = `${lastName.toLowerCase()}@e2e.certifyhub.test`;

  await page.getByRole("link", { name: "Add participant" }).click();
  await field(page, "First name").fill("Mary");
  await field(page, "Nationality").selectOption("MW");
  await page.getByRole("button", { name: "Add participant" }).click();
  await expect(page.getByText("Enter a last name")).toBeVisible();
  await expect(field(page, "First name")).toHaveValue("Mary"); // a rejected form keeps what was typed
  await expect(field(page, "Nationality")).toHaveValue("MW");

  await field(page, "Last name").fill(lastName);
  await field(page, "Email").fill(email.toUpperCase());
  await field(page, "Date of birth").fill("1999-04-03");
  await field(page, "Address").fill("Secret Street 1");
  await page.getByRole("button", { name: "Add participant" }).click();
  await expect(page.getByText("Participant added.")).toBeVisible();
  await expect(page.getByRole("heading", { name: `Mary ${lastName}` })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  for (const value of ["3 Apr 1999", "Malawi", "Secret Street 1"]) await expect(page.getByRole("definition").filter({ hasText: value })).toBeVisible();
  expect(page.url()).not.toContain(lastName);

  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/detail.png`, fullPage: true });
  await page.getByRole("link", { name: "Edit" }).click();
  await field(page, "Phone").fill("+265 999 123 456");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  await expect(page.getByText("+265999123456")).toBeVisible();

  // The search works, survives the Back button, and never reaches the URL.
  await page.getByRole("navigation", { name: "Administration" }).getByRole("link", { name: "Participants" }).click();
  await field(page, "Search").fill(lastName);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("1 participant ·")).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/participants\?search=1$/);
  await page.getByRole("link", { name: `Mary ${lastName}` }).click();
  await expect(page.getByRole("heading", { name: "Personal details" })).toBeVisible();
  await page.goBack();
  await expect(field(page, "Search")).toHaveValue(lastName);
  await expect(page.getByText("1 participant ·")).toBeVisible();

  await page.getByRole("link", { name: `Mary ${lastName}` }).click();
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Archive participant" }).click();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
  await page.goto("/admin/participants?search=1");
  await expect(page.getByText("No participants match these filters.")).toBeVisible();
  await field(page, "Status").selectOption("archived");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("link", { name: `Mary ${lastName}` })).toBeVisible();
  await page.getByRole("link", { name: "Clear" }).click();
  await expect(page).toHaveURL(/\/admin\/participants$/);
  await expect(field(page, "Search")).toHaveValue("");
  await expect(field(page, "Status")).toHaveValue("");
});

test("a possible duplicate needs a reason, and the reason is in the history", async ({ browser }) => {
  const { page } = await signedIn(browser, await createUser("admin", ["ADMIN"]));
  const lastName = `Phiri${letters()}`;
  const fill = async () => {
    await page.goto("/admin/participants/new");
    await field(page, "First name").fill("Grace");
    await field(page, "Last name").fill(lastName);
    await field(page, "Date of birth").fill("2001-02-03");
    await page.getByRole("button", { name: "Add participant" }).click();
  };
  await fill();
  await expect(page.getByText("Participant added.")).toBeVisible();

  await fill();
  await expect(page.getByRole("heading", { name: "Nothing was saved" })).toBeVisible();
  await expect(page.getByText("same name and date of birth")).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/duplicate.png`, fullPage: true });
  await page.getByRole("button", { name: "Save as a different person" }).click();
  await expect(page.getByText("at least 5 characters")).toBeVisible();
  await field(page, "Why is this a different person?").fill("Cousins with the same name");
  await page.getByRole("button", { name: "Save as a different person" }).click();
  await expect(page.getByText("Participant added.")).toBeVisible();
  await expect(page.getByText("Reason: Cousins with the same name")).toBeVisible();

  if (process.env.SHOTS) await page.goto("/admin/participants").then(() => page.getByRole("table").waitFor()).then(() => page.screenshot({ path: `${process.env.SHOTS}/list.png` }));
  await page.goto("/admin/dashboard");
  await expect(page.getByText(/saved participant P-\d{6} despite a possible duplicate/).first()).toBeVisible();
  await expect(page.getByText(lastName)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Participants", exact: true }).last()).toBeVisible();
});

test("staff who can't edit see no personal details, forms or foreign records", async ({ browser }) => {
  const registrar = await createUser("registrar", ["REGISTRAR"]);
  const id = `e2e-${randomUUID()}`;
  await withTestDatabase((db) =>
    db.query(
      `INSERT INTO participant (id, organisation_id, participant_number, first_name, last_name, name_key, last_name_key, search_text, date_of_birth, address, created_by_id, updated_at)
       SELECT $1, id, 'P-9' || lpad((random() * 1e8)::int::text, 8, '0'), 'Read', 'Only', 'read only', 'only', 'read only', '1999-04-03', 'Secret Street 1', $2, now()
       FROM organisation WHERE slug = 'default'`,
      [id, registrar.id],
    ),
  );
  const { page, context } = await signedIn(browser, await createUser("officer", ["RESULTS_OFFICER"]));
  await page.goto(`/admin/participants/${id}`);
  await expect(page.getByRole("heading", { name: "Read Only" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Contact" })).toBeVisible();
  for (const name of ["Personal details", "Status", "History"]) await expect(page.getByRole("heading", { name })).toHaveCount(0);

  const get = (path: string) => context.request.get(path, { maxRedirects: 0 });
  const body = await (await get(`/admin/participants/${id}`)).text();
  for (const secret of ["Secret Street", "1999-04-03", "3 Apr 1999"]) expect(body).not.toContain(secret);
  expect((await get("/admin/participants/new")).status()).toBe(403);
  expect((await get(`/admin/participants/${id}/edit`)).status()).toBe(403);
  expect((await get("/admin/participants/nobody")).status()).toBe(404);
});

test("details don't linger: an abandoned form starts empty, and signing out clears the page", async ({ browser }) => {
  const { page } = await signedIn(browser, await createUser("shared", ["REGISTRAR"]));
  const openForm = async () => {
    await page.getByRole("link", { name: "Add participant" }).click();
    await expect(page).toHaveURL(/\/admin\/participants\/new$/);
  };
  await openForm();
  await field(page, "First name").fill("Abandoned");
  await field(page, "Address").fill("Abandoned Road");
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/\/admin\/participants$/);

  await openForm();
  for (const label of ["First name", "Address"]) await expect(field(page, label)).toHaveValue("");
  await field(page, "First name").fill("Mary");
  await field(page, "Last name").fill(`Shared${letters()}`);
  await field(page, "Address").fill("Secret Street 1");
  await page.getByRole("button", { name: "Add participant" }).click();
  await expect(page.getByText("Participant added.")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect.poll(() => page.content()).not.toContain("Secret Street");
  await page.goBack();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect(await page.content()).not.toContain("Secret Street");
});

test("the participant pages fit a phone", async ({ browser }) => {
  const { page } = await signedIn(browser, await createUser("phone", ["REGISTRAR"]));
  await page.setViewportSize({ width: 360, height: 740 });
  for (const path of ["/admin/dashboard", "/admin/participants", "/admin/participants/new"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/phone${path.replaceAll("/", "-")}.png`, fullPage: true });
    expect([path, await page.evaluate(() => document.documentElement.scrollWidth)]).toEqual([path, 360]);
  }
});
