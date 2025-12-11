import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { CLIENT_IP_HEADER } from "./constants";
import type { TestUser } from "./database";

/** A documentation-range address (2001:db8::/32), so each visitor has its own per-IP limits. */
export const randomIp = () =>
  `2001:db8::${[0, 0, 0, 0].map(() => Math.floor(Math.random() * 0xffff + 1).toString(16)).join(":")}`;

/** A separate browser profile: own cookies, own client IP. Closed with the browser. */
export async function newVisitor(browser: Browser, ip = randomIp()): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ extraHTTPHeaders: { [CLIENT_IP_HEADER]: ip } });
  return { context, page: await context.newPage() };
}

export async function fillSignIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function signIn(page: Page, user: Pick<TestUser, "email" | "password">) {
  await page.goto("/login");
  await fillSignIn(page, user.email, user.password);
  await expect(page).toHaveURL(/\/(admin|portal)\/dashboard$/);
}

export async function signedIn(browser: Browser, user: TestUser) {
  const visitor = await newVisitor(browser);
  await signIn(visitor.page, user);
  return visitor;
}
