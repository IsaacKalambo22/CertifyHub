import { expect, test, type Page } from "@playwright/test";
import { createUser, findUser, PASSWORD, uniqueEmail } from "./support/database";
import { messagesTo, waitForEmail } from "./support/mailpit";
import { newVisitor, signedIn, signIn } from "./support/session";

async function invite(page: Page, email: string, roles: string[]) {
  await page.goto("/admin/users/new");
  await page.getByLabel("First name").fill("Ivy");
  await page.getByLabel("Last name").fill("Invitee");
  await page.getByLabel("Email").fill(email);
  for (const role of roles) await page.getByRole("checkbox", { name: role }).check();
  await page.getByRole("button", { name: "Send invitation" }).click();
}

async function activate(page: Page, password: string) {
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Activate account" }).click();
}

test("an administrator invites a registrar, who activates the account and signs in", async ({ browser }) => {
  const admin = await signedIn(browser, await createUser("inviter", ["ADMIN"]));
  const email = uniqueEmail("invitee");
  await invite(admin.page, email, ["Registrar"]);
  await expect(admin.page).toHaveURL(/\/admin\/users\/[^/]+\?notice=invited$/);
  await expect(admin.page.getByText("Invitation sent.")).toBeVisible();

  const { page } = await newVisitor(browser);
  const { link } = await waitForEmail(email);
  await page.goto(link);
  await expect(page).toHaveURL(/\/accept-invitation$/);
  await expect(page.getByText(/Hello Ivy/)).toBeVisible();

  await activate(page, "1Q2W3E4R5T");
  await expect(page.getByText(/too common and easy to guess/)).toBeVisible();
  await activate(page, PASSWORD);
  await expect(page).toHaveURL(/\/login\?notice=invitation-accepted$/);

  await signIn(page, { email, password: PASSWORD });
  await expect(page).toHaveURL(/\/admin\/dashboard$/);
  await expect(page.getByRole("navigation", { name: "Administration" }).getByText("Users")).toHaveCount(0);
  expect(await findUser(email)).toMatchObject({ status: "ACTIVE", roles: ["REGISTRAR"] });

  await page.goto(link);
  await expect(page.getByText(/invalid, has expired or was already used/)).toBeVisible();
});

test("resending replaces the link; revoking (confirmed in a dialog) kills it; a new one can be sent", async ({ browser }) => {
  const { page } = await signedIn(browser, await createUser("inviter", ["ADMIN"]));
  const email = uniqueEmail("invitee");
  await invite(page, email, ["Registrar"]);
  const first = await waitForEmail(email);

  await page.getByRole("button", { name: "Resend invitation" }).click();
  await expect(page.getByText(/A new invitation was sent/)).toBeVisible();
  const second = await waitForEmail(email, 2);
  const visitor = await newVisitor(browser);
  await visitor.page.goto(first.link);
  await expect(visitor.page.getByText(/invalid, has expired/)).toBeVisible();
  await visitor.page.goto(second.link);
  await expect(visitor.page.getByText(/Hello Ivy/)).toBeVisible();

  await page.getByRole("button", { name: "Revoke invitation" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke invitation" }).click();
  await expect(page.getByRole("button", { name: "Send new invitation" })).toBeVisible();
  // The page was already open in the invitee's browser: submitting it now must fail.
  await activate(visitor.page, PASSWORD);
  await expect(visitor.page.getByText(/invalid, has expired/)).toBeVisible();

  await page.getByRole("button", { name: "Send new invitation" }).click();
  const third = await waitForEmail(email, 3);
  await visitor.page.goto(third.link);
  await activate(visitor.page, PASSWORD);
  await expect(visitor.page).toHaveURL(/notice=invitation-accepted$/);
});

test("an ADMIN can't invite administrators, even with a tampered form", async ({ browser }) => {
  const { page } = await signedIn(browser, await createUser("inviter", ["ADMIN"]));
  await page.goto("/admin/users/new");
  const box = page.locator('input[value="SUPER_ADMIN"]');
  await expect(box).toBeDisabled();
  await expect(page.locator('input[value="ADMIN"]')).toBeDisabled();

  const email = uniqueEmail("escalate");
  await page.getByLabel("First name").fill("Eve");
  await page.getByLabel("Last name").fill("Escalates");
  await page.getByLabel("Email").fill(email);
  await box.evaluate((el: HTMLInputElement) => {
    el.disabled = false;
    el.checked = true;
  });
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("Only a super administrator can grant or revoke the administrator roles.")).toBeVisible();
  await expect(page.getByLabel("First name")).toHaveValue("Eve"); // not lost with the error
  expect(await findUser(email)).toBeNull();
  expect(await messagesTo(email)).toHaveLength(0);
});

test("an ADMIN can't resend or revoke a SUPER_ADMIN's invitation", async ({ browser }) => {
  const owner = await signedIn(browser, await createUser("owner", ["SUPER_ADMIN"]));
  const email = uniqueEmail("super-invitee");
  await invite(owner.page, email, ["Super administrator"]);
  await expect(owner.page).toHaveURL(/notice=invited$/);
  await expect(owner.page.getByRole("button", { name: "Revoke invitation" })).toBeVisible();

  const admin = await signedIn(browser, await createUser("admin", ["ADMIN"]));
  await admin.page.goto(new URL(owner.page.url()).pathname);
  await expect(admin.page.getByText(/so you can’t change their invitation/)).toBeVisible();
  await expect(admin.page.getByRole("button", { name: /invitation|Disable/ })).toHaveCount(0);
});
