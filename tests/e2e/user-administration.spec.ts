import { expect, test, type Page } from "@playwright/test";
import { auditActions, createUser, findUser } from "./support/database";
import { signedIn, signIn } from "./support/session";

/** Opens a confirmation dialog and confirms it. */
async function confirm(page: Page, open: string, action: string) {
  await page.getByRole("button", { name: open, exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: action }).click();
}

test("finding users by search, role and status", async ({ browser }) => {
  const registrar = await createUser("find-registrar", ["REGISTRAR"]);
  const outsider = await createUser("find-outsider", []);
  const { page } = await signedIn(browser, await createUser("finder", ["ADMIN"]));
  await page.getByRole("navigation", { name: "Administration" }).getByRole("link", { name: "Users" }).click();
  const rows = page.getByRole("table").getByRole("row");

  await page.getByLabel("Search").fill(registrar.email.toUpperCase());
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(rows).toHaveCount(2); // header + match
  await expect(rows.nth(1)).toContainText(registrar.email);

  await page.getByLabel("Role").selectOption("RESULTS_OFFICER");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("No users match these filters.")).toBeVisible();

  await page.goto(`/admin/users?q=${encodeURIComponent(outsider.email)}`); // belongs to no organisation
  await expect(page.getByText("No users match these filters.")).toBeVisible();
});

test("a role change applies to the user's next request and is audited", async ({ browser }) => {
  const target = await createUser("promote", ["PARTICIPANT"]);
  const targetSession = await signedIn(browser, target);
  const { page } = await signedIn(browser, await createUser("manager", ["ADMIN"]));
  await page.goto(`/admin/users/${target.id}`);

  await page.getByRole("button", { name: "Assign Registrar" }).click(); // ordinary role: no dialog
  await expect(page.getByRole("button", { name: "Revoke Registrar" })).toBeVisible();
  await targetSession.page.goto("/dashboard");
  await expect(targetSession.page).toHaveURL(/\/admin\/dashboard$/);

  await confirm(page, "Revoke Registrar", "Revoke role");
  await expect(page.getByRole("button", { name: "Assign Registrar" })).toBeVisible();
  await targetSession.page.goto("/admin/dashboard");
  await expect(targetSession.page).toHaveURL(/\/portal\/dashboard$/);

  expect(await auditActions(target.id)).toEqual(["user.role_assigned", "user.role_revoked"]);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Activity" })).toBeVisible();
});

test("disabling ends the user's session at once; re-enabling lets them back in", async ({ browser }) => {
  const target = await createUser("disable", ["REGISTRAR"]);
  const targetSession = await signedIn(browser, target);
  const { page } = await signedIn(browser, await createUser("manager", ["ADMIN"]));
  await page.goto(`/admin/users/${target.id}`);

  await confirm(page, "Disable account", "Disable account");
  await expect(page.getByRole("button", { name: "Re-enable account" })).toBeVisible();
  await targetSession.page.goto("/admin/dashboard");
  await expect(targetSession.page).toHaveURL(/\/login/);

  await page.getByRole("button", { name: "Re-enable account" }).click();
  await expect(page.getByRole("button", { name: "Disable account" })).toBeVisible();
  await targetSession.page.goto("/admin/dashboard");
  await expect(targetSession.page).toHaveURL(/\/login/); // the old session stays dead
  await signIn(targetSession.page, target);
});

test("the confirmation dialog is accessible and cancelling changes nothing", async ({ browser }) => {
  const target = await createUser("dialog", ["REGISTRAR"]);
  const { page } = await signedIn(browser, await createUser("manager", ["ADMIN"]));
  let nativeDialogs = 0;
  page.on("dialog", (d) => {
    nativeDialogs++;
    void d.dismiss();
  });
  await page.goto(`/admin/users/${target.id}`);
  const open = page.getByRole("button", { name: "Disable account" });

  await open.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("alertdialog", { name: "Disable this account?" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleDescription(new RegExp(target.email));
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused(); // the safe choice
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Disable account" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused(); // focus stays inside

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await open.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  expect(await findUser(target.email)).toMatchObject({ status: "ACTIVE" });
  expect(await auditActions(target.id)).toEqual([]);
  expect(nativeDialogs).toBe(0);

  // Cancelling must not "arm" the form: the next attempt asks again.
  await open.click();
  await expect(dialog).toBeVisible();
});

test("an ADMIN may give a SUPER_ADMIN an ordinary role but not touch their status or privileged roles", async ({ browser }) => {
  const owner = await createUser("owner", ["SUPER_ADMIN"]);
  const { page } = await signedIn(browser, await createUser("manager", ["ADMIN"]));
  await page.goto(`/admin/users/${owner.id}`);
  await expect(page.getByText(/so you can’t change their status/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Disable account" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /(Assign|Revoke) (Super a|A)dministrator/ })).toHaveCount(0);

  // Same form, different role: the server refuses what the page doesn't offer.
  const assign = page.getByRole("button", { name: "Assign Registrar" });
  const form = page.locator("form").filter({ has: assign });
  await form.evaluate((el: HTMLFormElement) => {
    el.querySelector<HTMLInputElement>('input[name="roleKey"]')!.value = "SUPER_ADMIN";
    el.querySelector<HTMLInputElement>('input[name="grant"]')!.value = "0";
  });
  await assign.click();
  await expect(page.getByText("Only a super administrator can grant or revoke the administrator roles.")).toBeVisible();
  expect((await findUser(owner.email))?.roles).toEqual(["SUPER_ADMIN"]);

  await page.reload();
  await page.getByRole("button", { name: "Assign Registrar" }).click();
  await expect(page.getByRole("button", { name: "Revoke Registrar" })).toBeVisible();
  expect((await findUser(owner.email))?.roles).toEqual(["REGISTRAR", "SUPER_ADMIN"]);
});

test("a SUPER_ADMIN confirms before granting administrator access, and nobody changes themselves", async ({ browser }) => {
  const owner = await createUser("owner", ["SUPER_ADMIN"]);
  const target = await createUser("new-admin", ["REGISTRAR"]);
  const { page } = await signedIn(browser, owner);
  await page.goto(`/admin/users/${target.id}`);
  await confirm(page, "Assign Administrator", "Assign role");
  await expect(page.getByRole("button", { name: "Revoke Administrator", exact: true })).toBeVisible();

  await page.goto(`/admin/users/${owner.id}`);
  await expect(page.getByText("You can’t change your own status.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Assign|Revoke|Disable)/ })).toHaveCount(0);
});

test("revoking from the role page", async ({ browser }) => {
  const target = await createUser("role-page", ["RESULTS_OFFICER", "REGISTRAR"]);
  const { page } = await signedIn(browser, await createUser("owner", ["SUPER_ADMIN"]));
  await page.goto("/admin/roles");
  await page.getByRole("link", { name: "Results officer" }).click();
  await expect(page.getByText(target.email, { exact: false }).first()).toBeVisible();
  await confirm(page, `Revoke from ${target.email}`, "Revoke role");
  await expect.poll(async () => (await findUser(target.email))?.roles).toEqual(["REGISTRAR"]);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Revoke from ${target.email}` })).toHaveCount(0);

  // Their only remaining role: revoking it would remove them from the organisation.
  await page.goto(`/admin/users/${target.id}`);
  await confirm(page, "Revoke Registrar", "Revoke role");
  await expect(page.getByText(/This is the user’s only role/)).toBeVisible();
  expect((await findUser(target.email))?.roles).toEqual(["REGISTRAR"]);
});
