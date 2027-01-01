import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";

test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, "Needs a Supabase stack");

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function totp(secret: string, at = Date.now()): { code: string; step: number } {
  let bits = "";
  for (const ch of secret.replace(/=+$/, "").replace(/\s/g, "").toUpperCase()) bits += ALPHABET.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const step = Math.floor(at / 30_000);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  const n = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return { code: String(n % 1_000_000).padStart(6, "0"), step };
}

test("two-step sign-in: turn on, sign out, sign in with a code, turn off", async ({ page }) => {
  test.setTimeout(180_000);
  const email = `mfa-${Date.now()}@example.com`;
  await page.goto("/signup");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Business name").fill("Secure Cooling");
  await page.getByLabel("Your name").fill("Owner");
  await page.getByRole("button", { name: "Create business" }).click();
  await expect(page).toHaveURL(/dashboard/);
  await expect(page.getByRole("link", { name: /turn on two-step sign-in/i })).toBeVisible();

  await page.goto("/security?start=1");
  const secret = (await page.getByLabel("Setup key").textContent())!.trim();
  const first = totp(secret);
  await page.getByLabel("6-digit code").fill("000000");
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "did not work" })).toBeVisible();
  await page.getByLabel("6-digit code").fill(first.code);
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Two-step sign-in is on.")).toBeVisible();

  await page.goto("/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/login/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/mfa/);
  await page.goto("/customers");
  await expect(page).toHaveURL(/mfa/);

  // A code is single use, so wait for the next 30-second step.
  const wait = (first.step + 1) * 30_000 - Date.now();
  if (wait > 0) await page.waitForTimeout(wait + 1500);
  await page.getByLabel("6-digit code").fill(totp(secret).code);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/dashboard/);
  await page.goto("/customers");
  await expect(page).toHaveURL(/customers/);

  await page.goto("/security");
  await page.getByRole("button", { name: "Turn off two-step sign-in" }).click();
  await expect(page.getByText("Two-step sign-in is off.")).toBeVisible();
});
