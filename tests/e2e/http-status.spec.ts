import { expect, test } from "@playwright/test";
import { createUser } from "./support/database";
import { newVisitor, signedIn } from "./support/session";

/** Status and headers of the first response, before any redirect is followed. */
async function statusOf(context: Awaited<ReturnType<typeof newVisitor>>["context"], path: string) {
  const response = await context.request.get(path, { maxRedirects: 0 });
  return { status: response.status(), location: response.headers().location, headers: response.headers(), body: await response.text() };
}

test("anonymous visitors get a redirect, not a 200", async ({ browser }) => {
  const { context } = await newVisitor(browser);
  for (const path of ["/admin/dashboard", "/admin/users", "/admin/users/anything", "/portal/dashboard", "/account"]) {
    const { status, location } = await statusOf(context, path);
    expect([path, status]).toEqual([path, 307]);
    expect(location).toContain(`/login?callbackUrl=${encodeURIComponent(path)}`);
  }
});

test("missing permission is a 403 that doesn't depend on whether the record exists", async ({ browser }) => {
  const existing = await createUser("secret", ["ADMIN"]);
  const { context, page } = await signedIn(browser, await createUser("registrar", ["REGISTRAR"]));
  const bodies = [];
  for (const path of ["/admin/users", "/admin/users/new", "/admin/roles", "/admin/roles/ADMIN", `/admin/users/${existing.id}`, "/admin/users/nobody"]) {
    const { status, headers, body } = await statusOf(context, path);
    expect([path, status]).toEqual([path, 403]);
    expect(headers["cache-control"]).toContain("no-store");
    expect(body).not.toContain(existing.email);
    bodies.push(body.length);
  }
  expect(new Set(bodies.slice(-2)).size).toBe(1); // existing and unknown ids: same page

  const response = await page.goto("/admin/users");
  expect(response?.status()).toBe(403);
  await expect(page.getByRole("heading", { name: "You don't have access to this page" })).toBeVisible();
  expect((await statusOf(context, "/forbidden")).status).toBe(403);
});

test("unknown pages, records and other people's users are 404s", async ({ browser }) => {
  const outsider = await createUser("outsider", []);
  const { context, page } = await signedIn(browser, await createUser("admin", ["ADMIN"]));
  for (const path of ["/admin/users/nobody", `/admin/users/${outsider.id}`, "/admin/users/%00", "/admin/roles/NOPE", "/admin/no-such-page", "/no-such-page"]) {
    const { status, body } = await statusOf(context, path);
    expect([path, status]).toEqual([path, 404]);
    expect(body).not.toContain(outsider.email);
  }
  const response = await page.goto(`/admin/users/${outsider.id}`);
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("allowed pages are 200 and participants are sent to their portal", async ({ browser }) => {
  const admin = await createUser("admin", ["ADMIN"]);
  const { context } = await signedIn(browser, admin);
  for (const path of ["/admin/dashboard", "/admin/users", "/admin/users/new", `/admin/users/${admin.id}`, "/admin/roles", "/admin/roles/ADMIN", "/account", "/account/security"]) {
    expect([path, (await statusOf(context, path)).status]).toEqual([path, 200]);
  }
  const participant = await signedIn(browser, await createUser("participant", ["PARTICIPANT"]));
  expect(await statusOf(participant.context, "/admin/dashboard")).toMatchObject({ status: 307, location: expect.stringContaining("/portal/dashboard") });
});

test("losing a permission while browsing leads to the 403 page on the next link", async ({ browser }) => {
  const target = await createUser("demoted", ["ADMIN", "REGISTRAR"]);
  const targetSession = await signedIn(browser, target);
  await expect(targetSession.page.getByRole("link", { name: "Roles" })).toBeVisible();

  const { page } = await signedIn(browser, await createUser("owner", ["SUPER_ADMIN"]));
  await page.goto(`/admin/users/${target.id}`);
  await page.getByRole("button", { name: "Revoke Administrator", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke role" }).click();
  await expect(page.getByRole("button", { name: "Assign Administrator", exact: true })).toBeVisible();

  await targetSession.page.getByRole("link", { name: "Roles" }).click();
  await expect(targetSession.page.getByRole("heading", { name: "You don't have access to this page" })).toBeVisible();
});

test("token pages can't be cached, indexed or leak a referrer", async ({ browser }) => {
  const { context } = await newVisitor(browser);
  for (const path of ["/verify-email", "/accept-invitation", "/reset-password", "/reset-password/open?token=bad"]) {
    const { headers } = await statusOf(context, path);
    expect(headers["referrer-policy"]).toBe("no-referrer");
    expect(headers["x-robots-tag"]).toContain("noindex");
    expect(headers["cache-control"]).toContain("no-store");
  }
});
