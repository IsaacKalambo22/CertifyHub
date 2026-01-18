import { expect, test } from "@playwright/test";
import { auditActions, createUser, PASSWORD, uniqueEmail } from "./support/database";
import { messagesTo, waitForEmail } from "./support/mailpit";
import { fillSignIn, newVisitor, signedIn, signIn } from "./support/session";

const NEW_PASSWORD = "a brand new e2e passphrase";

test("a forgotten password is reset by email and every session ends", async ({ browser }) => {
  const user = await createUser("forgot", ["PARTICIPANT"]);
  const oldDevice = await signedIn(browser, user);

  const { page } = await newVisitor(browser);
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  // The sign-in page has an Email field too, so wait for the next page before typing.
  await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
  await page.getByLabel("Email").fill(user.email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(/If an account exists/)).toBeVisible();

  const { link } = await waitForEmail(user.email);
  await page.goto(link);
  await expect(page).toHaveURL(/\/reset-password$/);
  const set = async (password: string) => {
    await page.getByLabel("New password", { exact: true }).fill(password);
    await page.getByLabel("Confirm new password").fill(password);
    await page.getByRole("button", { name: "Set new password" }).click();
  };
  await set("QWERTYUIOP");
  await expect(page.getByText(/too common and easy to guess/)).toBeVisible();
  await set(NEW_PASSWORD);
  await expect(page).toHaveURL(/\/login\?notice=password-reset$/);

  await oldDevice.page.goto("/portal/dashboard");
  await expect(oldDevice.page).toHaveURL(/\/login/);

  await fillSignIn(page, user.email, user.password);
  await expect(page.getByText("Invalid email or password.")).toBeVisible();
  await signIn(page, { email: user.email, password: NEW_PASSWORD });

  await page.goto(link);
  await expect(page.getByText("This reset link is invalid, has expired or was already used.")).toBeVisible();
  await waitForEmail(user.email, 2); // "your password was changed"
  expect(await auditActions(user.id)).toEqual(["user.password_reset_requested", "user.password_reset", "user.sessions_revoked"]);
});

test("a reset request for an unknown address gets the same answer and sends nothing", async ({ browser }) => {
  const known = await createUser("known", ["PARTICIPANT"]);
  const answers: string[] = [];
  const unknown = uniqueEmail("unknown");
  for (const email of [known.email, unknown]) {
    const { page } = await newVisitor(browser);
    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText(/If an account exists/)).toBeVisible();
    answers.push((await page.getByRole("status").innerText()).replace(email, "X"));
  }
  expect(answers[0]).toBe(answers[1]);
  await waitForEmail(known.email);
  expect(await messagesTo(unknown)).toHaveLength(0);
});

test("changing the password signs out every device, this one included", async ({ browser }) => {
  const user = await createUser("change", ["PARTICIPANT"]);
  const other = await signedIn(browser, user);
  const { page } = await signedIn(browser, user);
  await page.goto("/account/security");
  const change = async (current: string, next: string) => {
    await page.getByLabel("Current password").fill(current);
    await page.getByLabel("New password", { exact: true }).fill(next);
    await page.getByLabel("Confirm new password").fill(next);
    await page.getByRole("button", { name: "Change password" }).click();
  };
  await change("not my password", NEW_PASSWORD);
  await expect(page.getByText("Your current password is incorrect")).toBeVisible();
  await change(user.password, "Qwertyuiop");
  await expect(page.getByText(/too common and easy to guess/)).toBeVisible();
  await change(user.password, NEW_PASSWORD);
  await expect(page).toHaveURL(/\/login\?notice=password-changed$/);

  await other.page.goto("/account");
  await expect(other.page).toHaveURL(/\/login/);
  await signIn(page, { email: user.email, password: NEW_PASSWORD });
});

test("sign out ends this session; sign out everywhere ends them all", async ({ browser }) => {
  const user = await createUser("signout", ["PARTICIPANT"]);
  const a = await signedIn(browser, user);
  const b = await signedIn(browser, user);

  await a.page.getByRole("button", { name: "Sign out" }).click();
  await expect(a.page).toHaveURL(/\/login/);
  await a.page.goto("/portal/dashboard");
  await expect(a.page).toHaveURL(/\/login/);
  await b.page.goto("/account/security");
  await expect(b.page).toHaveURL(/\/account\/security$/);

  await signIn(a.page, user);
  await b.page.getByRole("button", { name: "Sign out everywhere" }).click();
  await expect(b.page).toHaveURL(/notice=signed-out-everywhere$/);
  await a.page.goto("/portal/dashboard");
  await expect(a.page).toHaveURL(/\/login/);
});

test("repeated wrong passwords lock the account for that address, known or not", async ({ browser }) => {
  test.setTimeout(120_000); // 22 sign-in attempts
  const user = await createUser("lockout", ["PARTICIPANT"]);
  for (const email of [user.email, uniqueEmail("nobody")]) {
    const { page } = await newVisitor(browser);
    await page.goto("/login");
    for (let i = 0; i < 10; i++) {
      const answered = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/login"));
      await fillSignIn(page, email, `wrong ${i}`);
      await (await answered).finished();
      await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
      await expect(page.getByText("Invalid email or password.")).toBeVisible();
    }
    await fillSignIn(page, email, PASSWORD); // correct for the real account
    await expect(page.getByText(/Too many sign-in attempts/)).toBeVisible();
  }
});

test("sign-in returns to the requested page but never to another site", async ({ browser }) => {
  const user = await createUser("callback", ["PARTICIPANT"]);
  const { page } = await newVisitor(browser);
  await page.goto("/account/security");
  await expect(page).toHaveURL(/\/login\?callbackUrl=%2Faccount%2Fsecurity$/);
  await fillSignIn(page, user.email, user.password);
  await expect(page).toHaveURL(/\/account\/security$/);

  for (const target of ["https://example.com/", "//example.com", "/\\example.com", "/\t/example.com"]) {
    const visitor = await newVisitor(browser);
    await visitor.page.goto(`/login?callbackUrl=${encodeURIComponent(target)}`);
    await fillSignIn(visitor.page, user.email, user.password);
    await expect(visitor.page).toHaveURL("/portal/dashboard");
  }
});

test("users edit their own name", async ({ browser }) => {
  const { page } = await signedIn(browser, await createUser("profile", ["PARTICIPANT"]));
  await page.goto("/account");
  await page.getByLabel("First name").fill("Grace");
  await page.getByLabel("Last name").fill("Hopper");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Your name has been updated.")).toBeVisible();
  await page.goto("/portal/dashboard");
  await expect(page.getByText("Welcome, Grace Hopper.")).toBeVisible();
});
