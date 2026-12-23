import { expect, test, type Page } from "@playwright/test";

test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, "Needs a Supabase stack");

async function register(page: Page, email: string, business: string) {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/onboarding/);
  await page.getByLabel("Business name").fill(business);
  await page.getByLabel("Your name").fill("Test Owner");
  await page.getByRole("button", { name: "Create business" }).click();
  await expect(page).toHaveURL(/dashboard/);
  await expect(page.getByText(business)).toBeVisible();
}

test("signed-out visitors are sent to sign in", async ({ page }) => {
  await page.goto("/customers");
  await expect(page).toHaveURL(/login/);
});

test("sign up, onboard, add a branch, sign out, and stay isolated", async ({ page, browser }) => {
  const stamp = Date.now();
  const email = `owner-a-${stamp}@example.com`;
  await register(page, email, `Alpha ${stamp}`);
  await expect(page.getByText("DEMO DATA")).toHaveCount(0);

  await page.goto("/settings");
  await page.getByLabel("Branch name").fill("Pune West");
  await page.getByRole("button", { name: "Add branch" }).click();
  await expect(page.getByText("Branch added.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Pune West" })).toBeVisible();

  const other = await browser.newContext({ baseURL: "http://127.0.0.1:3000" });
  const second = await other.newPage();
  await register(second, `owner-b-${stamp}@example.com`, `Beta ${stamp}`);
  await second.goto("/settings");
  await expect(second.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(second.getByText("Pune West")).toHaveCount(0);
  await other.close();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/login/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/login/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/dashboard/);
});
