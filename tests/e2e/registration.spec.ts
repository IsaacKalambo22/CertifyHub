import { expect, test, type Page } from "@playwright/test";
import { createUser, findUser, PASSWORD, uniqueEmail } from "./support/database";
import { messagesTo, waitForEmail } from "./support/mailpit";
import { fillSignIn, newVisitor } from "./support/session";

async function register(page: Page, email: string, password = PASSWORD) {
  await page.goto("/register");
  await page.getByLabel("First name").fill("Ada");
  await page.getByLabel("Last name").fill("Lovelace");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

test("a visitor registers, is held at verification, verifies and reaches the portal", async ({ browser }) => {
  const { page, context } = await newVisitor(browser);
  const email = uniqueEmail("register");
  await register(page, email);
  await expect(page.getByText("Check your email")).toBeVisible();
  const first = await waitForEmail(email);

  // Signed in but unverified: every protected area leads back to verification.
  await page.goto("/login");
  await fillSignIn(page, email, PASSWORD);
  await expect(page).toHaveURL(/\/verify-email$/);
  for (const path of ["/portal/dashboard", "/account", "/admin/users"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/verify-email$/);
  }

  // A new link replaces the first one.
  await page.getByRole("button", { name: "Send a new link" }).click();
  await expect(page.getByText(/We sent a new link/)).toBeVisible();
  const second = await waitForEmail(email, 2);
  await page.goto(first.link);
  await page.getByRole("button", { name: "Confirm my email address" }).click();
  await expect(page.getByText(/invalid, has expired or was already used/)).toBeVisible();

  // Opening the link consumes nothing and leaves no token in the URL or in reach of scripts.
  await page.goto(second.link);
  await expect(page).toHaveURL(/\/verify-email$/);
  const token = new URL(second.link).searchParams.get("token")!;
  expect(await page.content()).not.toContain(token);
  expect(await page.evaluate(() => document.cookie)).not.toContain(token);
  expect((await context.cookies()).find((c) => c.name === "ch_email_verification")).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/verify-email",
  });
  expect((await findUser(email))?.email_verified).toBeNull();

  await page.getByRole("button", { name: "Confirm my email address" }).click();
  await expect(page.getByText("Your email address is verified.")).toBeVisible();
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/portal\/dashboard$/);
  await expect(page.getByText("Welcome, Ada Lovelace.")).toBeVisible();
  expect(await findUser(email)).toMatchObject({ status: "ACTIVE", roles: ["PARTICIPANT"] });

  // The link works once.
  await page.goto(second.link);
  await page.getByRole("button", { name: "Confirm my email address" }).click();
  await expect(page.getByText(/invalid, has expired or was already used/)).toBeVisible();
});

test("verifying on a device that isn't signed in confirms it and leads to sign-in", async ({ browser }) => {
  const { page } = await newVisitor(browser);
  const email = uniqueEmail("other-device");
  await register(page, email);
  const { link } = await waitForEmail(email);
  const phone = await newVisitor(browser);
  await phone.page.goto(link);
  await phone.page.getByRole("button", { name: "Confirm my email address" }).click();
  await expect(phone.page.getByText("Your email address is verified.")).toBeVisible();
  await phone.page.getByRole("link", { name: "Continue" }).click();
  await expect(phone.page).toHaveURL(/\/login/);
  expect((await findUser(email))?.email_verified).not.toBeNull();
});

test("registering a taken address looks the same and only tells its owner", async ({ browser }) => {
  const owner = await createUser("taken", ["PARTICIPANT"]);
  const { page } = await newVisitor(browser);
  await register(page, owner.email);
  await expect(page.getByText("Check your email")).toBeVisible();
  const taken = (await page.getByRole("status").innerText()).replace(owner.email, "X");

  const { page: other } = await newVisitor(browser);
  const fresh = uniqueEmail("fresh");
  await register(other, fresh);
  await expect(other.getByText("Check your email")).toBeVisible();
  expect((await other.getByRole("status").innerText()).replace(fresh, "X")).toBe(taken);

  expect((await waitForEmail(owner.email)).link).not.toContain("token");
});

test("common passwords are refused, whatever their case, and the form keeps its other values", async ({ browser }) => {
  const { page } = await newVisitor(browser);
  const email = uniqueEmail("common");
  for (const password of ["qwertyuiop", "QwertyUIOP"]) {
    await register(page, email, password);
    await expect(page.getByText("This password is too common and easy to guess. Choose a different one.")).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveValue(email);
  }
  expect(await findUser(email)).toBeNull();
  expect(await messagesTo(email)).toHaveLength(0);
});

test("registration is limited per client address", async ({ browser }) => {
  const { page } = await newVisitor(browser);
  for (let i = 0; i < 5; i++) {
    await register(page, uniqueEmail("burst"));
    await expect(page.getByText("Check your email")).toBeVisible();
  }
  const blocked = uniqueEmail("burst");
  await register(page, blocked);
  await expect(page.getByText(/Too many attempts/)).toBeVisible();
  expect(await findUser(blocked)).toBeNull();
});
