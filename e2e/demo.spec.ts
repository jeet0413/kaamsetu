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

test("demo mode saves nothing", async ({ page }) => {
  await page.goto("/settings");
  await page.getByLabel("Branch name").fill("Another");
  await page.getByRole("button", { name: "Add branch" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "nothing is saved" })).toBeVisible();
  await expect(page.getByLabel("Branch name")).toHaveValue("Another");
});
