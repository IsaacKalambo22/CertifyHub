import { expect, test } from "@playwright/test";
import { createUser } from "./support/database";
import { signedIn } from "./support/session";

test("an administrator sees figures, recent activity and links to the matching lists", async ({ browser }) => {
  const { page } = await signedIn(browser, await createUser("admin", ["ADMIN"]));
  const target = await createUser("subject", ["PARTICIPANT"]);
  await page.goto(`/admin/users/${target.id}`);
  await page.getByRole("button", { name: "Assign Registrar" }).click();
  await expect(page.getByRole("button", { name: "Revoke Registrar" })).toBeVisible();

  await page.getByRole("navigation", { name: "Administration" }).getByRole("link", { name: "Dashboard" }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard$/);
  for (const name of ["New users", "Users by role", "Recent activity"]) await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText(`gave ${target.name} the Registrar role`)).toBeVisible();
  await expect(page.getByText("Failed sign-ins")).toBeVisible();

  await page.getByText("Show as a table").click();
  await expect(page.getByRole("table", { name: "New users per day" }).getByRole("row")).toHaveCount(15);

  await page.getByRole("link", { name: "Active accounts" }).click();
  await expect(page).toHaveURL(/\/admin\/users\?status=ACTIVE$/);
  await expect(page.getByRole("navigation", { name: "Administration" }).getByRole("link", { name: "Users" })).toHaveAttribute("aria-current", "page");
});

test("staff without user administration see participant figures but no user figures", async ({ browser }) => {
  const { page } = await signedIn(browser, await createUser("registrar", ["REGISTRAR"]));
  await expect(page.getByRole("region", { name: "Participants at a glance" })).toBeVisible();
  for (const text of ["Open invitations", "Recent activity", "Invite user"]) await expect(page.getByText(text)).toHaveCount(0);
});

test("the menu works on a phone, and nothing overflows", async ({ browser }) => {
  const { page } = await signedIn(browser, await createUser("phone", ["ADMIN"]));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/admin/dashboard");
  await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await page.getByRole("button", { name: "Open menu" }).click();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dash-menu.png` });
  await page.getByRole("navigation", { name: "Administration" }).getByRole("link", { name: "Roles" }).click();
  await expect(page).toHaveURL(/\/admin\/roles$/);
  await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
});
