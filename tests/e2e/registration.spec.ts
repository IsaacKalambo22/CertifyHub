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

/** Pastes into the code box the way a person does: real clipboard, real shortcut. */
async function paste(page: Page, text: string) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await page.getByLabel("Verification code").focus();
  await page.keyboard.press("ControlOrMeta+V");
}

const INCORRECT = /That code is incorrect or has expired/;
const otherCode = (code: string) => (code === "000000" ? "000001" : "000000");

test("a visitor registers, pastes the emailed code, signs in and reaches the portal", async ({ browser }) => {
  const { page, context } = await newVisitor(browser);
  const email = uniqueEmail("register");
  await register(page, email);
  await expect(page).toHaveURL(/\/verify-email$/);
  await expect(page.getByText(email)).toBeVisible();

  const cookie = (await context.cookies()).find((c) => c.name === "ch_email_verification");
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/verify-email" });
  expect(await page.content()).not.toContain(cookie!.value);

  const { code, text, link, subject } = await waitForEmail(email);
  expect([link, subject.includes(code), text.includes(cookie!.value)]).toEqual(["", false, false]);

  // A wrong code clears the box and says so; the right one then submits itself on paste.
  await page.getByLabel("Verification code").pressSequentially(otherCode(code));
  await expect(page.getByText(INCORRECT)).toBeVisible();
  await expect(page.getByLabel("Verification code")).toHaveValue("");
  expect((await findUser(email))?.email_verified).toBeNull();
  await paste(page, ` ${code.slice(0, 3)} ${code.slice(3)} `);
  await expect(page).toHaveURL(/\/login\?notice=email-verified$/);
  await expect(page.getByText("Your email address is verified. Sign in to continue.")).toBeVisible();

  await fillSignIn(page, email, PASSWORD);
  await expect(page).toHaveURL(/\/portal\/dashboard$/);
  await expect(page.getByText("Welcome, Ada Lovelace.")).toBeVisible();
  expect(await findUser(email)).toMatchObject({ status: "ACTIVE", roles: ["PARTICIPANT"] });
});

test("an unverified user who signs in is held at verification and can use a new code", async ({ browser }) => {
  const { page: first } = await newVisitor(browser);
  const email = uniqueEmail("later");
  await register(first, email);
  const old = await waitForEmail(email);

  const { page } = await newVisitor(browser); // another device: no pending cookie
  await page.goto("/verify-email");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(page.getByLabel("Verification code")).toHaveCount(0);
  await page.goto("/login");
  await fillSignIn(page, email, PASSWORD);
  await expect(page).toHaveURL(/\/verify-email$/);
  for (const path of ["/portal/dashboard", "/account", "/admin/users"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/verify-email$/);
  }

  await page.getByRole("button", { name: "Send a new code" }).click();
  await expect(page.getByText(/Earlier codes no longer work/)).toBeVisible();
  const { code } = await waitForEmail(email, 2);
  if (old.code !== code) {
    await page.getByLabel("Verification code").pressSequentially(old.code);
    await expect(page.getByText(INCORRECT)).toBeVisible();
  }
  await page.getByLabel("Verification code").pressSequentially(code);
  await expect(page).toHaveURL(/\/portal\/dashboard$/); // already signed in
});

test("registering a taken address looks the same, has no working code, and only tells its owner", async ({ browser }) => {
  const owner = await createUser("taken", ["PARTICIPANT"]);
  const fresh = uniqueEmail("fresh");
  const seen: string[] = [];
  for (const email of [owner.email, fresh]) {
    const { page } = await newVisitor(browser);
    await register(page, email);
    await expect(page).toHaveURL(/\/verify-email$/);
    await expect(page.getByLabel("Verification code")).toBeVisible();
    const before = (await page.getByRole("main").innerText()).replaceAll(email, "X");
    const { code } = await waitForEmail(email);
    await page.getByLabel("Verification code").pressSequentially(otherCode(code));
    await expect(page.getByText(INCORRECT)).toBeVisible();
    await page.getByRole("button", { name: "Send a new code" }).click();
    await expect(page.getByText(/Earlier codes no longer work/)).toBeVisible();
    seen.push(before + (await page.getByRole("main").innerText()).replaceAll(email, "X"));
  }
  expect(seen[0]).toBe(seen[1]);
  const notice = await waitForEmail(owner.email, 2);
  expect([notice.code, notice.link.includes("token")]).toEqual(["", false]);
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
    await expect(page).toHaveURL(/\/verify-email$/);
  }
  const blocked = uniqueEmail("burst");
  await register(page, blocked);
  await expect(page.getByText(/Too many attempts/)).toBeVisible();
  expect(await findUser(blocked)).toBeNull();
});
