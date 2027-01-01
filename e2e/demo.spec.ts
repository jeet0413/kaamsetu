import { expect, test } from "@playwright/test";

test.skip(!!process.env.NEXT_PUBLIC_SUPABASE_URL, "Demo mode only");

test("demo mode is labelled and every section fits a phone screen", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/dashboard/);
  for (const name of ["Home", "Jobs", "Customers", "Products", "Invoices", "Settings"]) {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("DEMO DATA")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), name).toBe(true);
  }
});

test("claims, AMC, alerts, messages and inbox pages load in demo mode without data", async ({ page }) => {
  for (const [path, heading] of [["/reminders", "Alerts"], ["/claims", "Manufacturer claims"], ["/amc", "AMC contracts"], ["/messages", "Messages"], ["/inbox", "Inbox"]]) {
    await page.goto(path!);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading!);
    await expect(page.getByText("DEMO DATA")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), path).toBe(true);
  }
});

test("demo mode saves nothing", async ({ page }) => {
  await page.goto("/settings");
  await page.getByLabel("Branch name").fill("Another");
  await page.getByRole("button", { name: "Add branch" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "nothing is saved" })).toBeVisible();
  await expect(page.getByLabel("Branch name")).toHaveValue("Another");
});

test("demo customers can be searched and opened", async ({ page }) => {
  await page.goto("/customers");
  await page.getByRole("searchbox").fill("kulk");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);
  await page.getByRole("link", { name: /Kulkarni/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Kulkarni");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("health check answers without data", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: "ok", database: "demo" });
});

test("downloads are refused in demo mode", async ({ request }) => {
  expect((await request.get("/api/export/customers")).status()).toBe(403);
});
