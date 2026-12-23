import { expect, test, type Browser, type Page } from "@playwright/test";

test.skip(!process.env.NEXT_PUBLIC_SUPABASE_URL, "Needs a Supabase stack");

const PASSWORD = "correct-horse-battery";
const stamp = Date.now();

async function createJob(owner: Page, complaint: string) {
  await owner.goto("/jobs/new");
  await owner.getByLabel("Customer").selectOption({ label: "Agarwal · +919876543210" });
  await owner.getByRole("button", { name: "Continue" }).click();
  await owner.getByLabel("Appliance").selectOption({ label: "Voltas 183V · SN-100" });
  await owner.getByLabel("What is the problem?").fill(complaint);
  await owner.getByRole("button", { name: "Create job" }).click();
  await expect(owner.getByRole("heading", { level: 1 })).toContainText("KS-");
  return owner.url();
}

async function fillCredentials(page: Page, email: string, button: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: button }).click();
}

async function join(owner: Page, browser: Browser, role: string) {
  const email = `${role.toLowerCase()}-${stamp}@example.com`;
  await owner.goto("/settings");
  await owner.getByLabel("Their name").fill(`${role} person`);
  await owner.getByLabel("Their email").fill(email);
  await owner.getByLabel("Their role").selectOption({ label: role });
  await owner.getByRole("button", { name: "Create invitation link" }).click();
  const link = await owner.getByLabel("Invitation link").inputValue();

  const context = await browser.newContext({ baseURL: "http://127.0.0.1:3000" });
  const page = await context.newPage();
  await page.goto(new URL(link).pathname);
  await page.getByRole("link", { name: "Create account" }).click();
  await fillCredentials(page, email, "Create account");
  await page.getByRole("button", { name: "Accept invitation" }).click();
  await expect(page).toHaveURL(/dashboard/);
  await expect(page.getByText(`${role} person · ${role}`)).toBeVisible();
  return page;
}

test("customers, consent, invitations and each role", async ({ page: owner, browser }) => {
  test.setTimeout(120_000);
  await owner.goto("/signup");
  await fillCredentials(owner, `team-owner-${stamp}@example.com`, "Create account");
  await owner.getByLabel("Business name").fill(`Team ${stamp}`);
  await owner.getByLabel("Your name").fill("Owner");
  await owner.getByRole("button", { name: "Create business" }).click();
  await expect(owner).toHaveURL(/dashboard/);

  await test.step("add a customer", async () => {
    await owner.goto("/customers/new");
    await owner.getByLabel("Name").fill("Agarwal");
    await owner.getByLabel("Mobile number").fill("98765 43210");
    await owner.getByRole("button", { name: "Save customer" }).click();
    await expect(owner.getByRole("heading", { level: 1 })).toHaveText("Agarwal");
  });

  await test.step("record then withdraw consent", async () => {
    await owner.getByText("Record or withdraw consent").click();
    await owner.getByLabel("How did they tell you?").fill("At the counter");
    await owner.getByRole("button", { name: "Save consent" }).click();
    await expect(owner.getByText(/WhatsApp · Service updates: Allowed/)).toBeVisible();
    await owner.getByLabel("Decision").selectOption("no");
    await owner.getByRole("button", { name: "Save consent" }).click();
    await expect(owner.getByText(/WhatsApp · Service updates: Withdrawn/)).toBeVisible();
  });

  await test.step("warn about a shared number, then allow it", async () => {
    await owner.goto("/customers/new");
    await owner.getByLabel("Name").fill("Agarwal Junior");
    await owner.getByLabel("Mobile number").fill("9876543210");
    await owner.getByRole("button", { name: "Save customer" }).click();
    await expect(owner.getByText("Agarwal already has this mobile number.")).toBeVisible();
    await owner.getByLabel("This is a different customer. Save anyway.").check();
    await owner.getByRole("button", { name: "Save customer" }).click();
    await expect(owner.getByRole("heading", { level: 1 })).toHaveText("Agarwal Junior");
    await owner.goto("/customers?q=junior");
    await expect(owner.getByRole("main").getByRole("listitem")).toHaveCount(1);
  });

  await test.step("register an appliance and block a duplicate serial", async () => {
    await owner.goto("/products/new");
    await owner.getByLabel("Customer").selectOption({ label: "Agarwal · +919876543210" });
    await owner.getByLabel("Brand").fill("Voltas");
    await owner.getByLabel("Model").fill("183V");
    await owner.getByLabel("Serial number (optional)").fill("sn-100");
    await owner.getByLabel("Purchase date (leave empty if unknown)").fill("2026-06-01");
    await owner.getByLabel("Warranty months (leave empty if unknown)").fill("12");
    await owner.getByRole("button", { name: "Save appliance" }).click();
    await expect(owner.getByRole("heading", { level: 1 })).toHaveText("Voltas 183V");
    await expect(owner.getByText("Within the warranty period until 31/05/2027")).toBeVisible();
    await expect(owner.getByText("A free repair needs the manufacturer's approval.")).toBeVisible();
    await owner.goto("/products/new");
    await owner.getByLabel("Customer").selectOption({ label: "Agarwal Junior · +919876543210" });
    await owner.getByLabel("Brand").fill("voltas");
    await owner.getByLabel("Model").fill("Other");
    await owner.getByLabel("Serial number (optional)").fill("SN-100");
    await owner.getByRole("button", { name: "Save appliance" }).click();
    await expect(owner.getByText(/already registered for Agarwal/)).toBeVisible();
  });

  const manager = await join(owner, browser, "Manager");
  await manager.goto("/customers");
  await expect(manager.getByRole("link", { name: "Add customer" })).toBeVisible();
  await manager.goto("/settings");
  await expect(manager.getByRole("heading", { name: "Invite staff" })).toHaveCount(0);

  const viewer = await join(owner, browser, "Viewer");
  await viewer.goto("/customers");
  await expect(viewer.getByRole("main").getByRole("listitem")).toHaveCount(2);
  await expect(viewer.getByRole("link", { name: "Add customer" })).toHaveCount(0);
  await viewer.goto("/customers/new");
  await expect(viewer.getByRole("heading", { name: "Add customer" })).toHaveCount(0);

  await viewer.goto("/products");
  await expect(viewer.getByRole("link", { name: "Register appliance" })).toHaveCount(0);

  const technician = await join(owner, browser, "Technician");
  await expect(technician.getByRole("link", { name: "Invoices" })).toHaveCount(0);
  await technician.goto("/customers");
  await expect(technician.getByText("No customers yet.")).toBeVisible();

  await test.step("create, schedule and complete a repair job", async () => {
    const jobUrl = await createJob(owner, "AC not cooling");
    await expect(owner.getByText(/does not guarantee a free repair/)).toBeVisible();
    await createJob(owner, "Unassigned second job");

    await owner.goto(jobUrl);
    await owner.getByLabel("Assign to").selectOption({ label: "Technician person" });
    await owner.getByLabel("Date and time").fill("2027-03-01T10:30");
    await owner.getByRole("button", { name: "Schedule job" }).click();
    await expect(owner.getByText("Scheduled.")).toBeVisible();
    await owner.reload();
    await expect(owner.getByText("Status: Scheduled")).toBeVisible();
    await expect(owner.getByText(/Visit: 01\/03\/2027, 10:30 am/)).toBeVisible();

    await technician.goto("/jobs");
    await expect(technician.getByRole("main").getByRole("listitem")).toHaveCount(1);
    await technician.getByRole("link", { name: /AC not cooling/ }).click();
    await expect(technician.getByText("Cancel this job")).toHaveCount(0);
    await expect(technician.getByText("Schedule job")).toHaveCount(0);
    for (const [button, status] of [["Start travelling", "En route"], ["I have arrived", "Arrived"], ["Start work", "In progress"], ["Mark work completed", "Completed"]]) {
      await technician.getByRole("button", { name: button! }).click();
      await expect(technician.getByText(`Status: ${status}`)).toBeVisible();
    }
    await technician.goto("/customers");
    await expect(technician.getByRole("main").getByRole("listitem")).toHaveCount(1);

    await owner.goto(jobUrl);
    await expect(owner.getByText("Status: Completed")).toBeVisible();
    await expect(owner.getByRole("listitem").filter({ hasText: "Arrived" })).toHaveCount(1);
  });

  await test.step("removing access takes effect", async () => {
    await owner.goto("/settings");
    await owner.getByText("Change Viewer person").click();
    const row = owner.getByRole("listitem").filter({ hasText: "Change Viewer person" });
    await row.getByLabel("Access").selectOption("removed");
    await row.getByRole("button", { name: "Save" }).click();
    await expect(row.getByText("Saved.")).toBeVisible();
    await viewer.goto("/customers");
    await expect(viewer).toHaveURL(/onboarding/);
  });
});
