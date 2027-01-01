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
  test.setTimeout(360_000);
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

  await test.step("estimate, invoice and payments", async () => {
    await owner.goto("/settings");
    await owner.getByLabel("Address (printed on invoices)").fill("12 Market Road, Adelaide Demo Lane");
    await owner.getByLabel("UPI ID for payment requests").fill("demoshop@bank");
    await owner.getByRole("button", { name: "Save business details" }).click();
    await expect(owner.getByText("Saved.").first()).toBeVisible();

    const url = await createJob(owner, "Billing job");
    await owner.getByLabel("Assign to").selectOption({ label: "Technician person" });
    await owner.getByLabel("Date and time").fill("2027-03-02T10:30");
    await owner.getByRole("button", { name: "Schedule job" }).click();
    await expect(owner.getByText("Status: Scheduled")).toBeVisible();

    await owner.getByRole("button", { name: "Start a repair estimate" }).click();
    await expect(owner.getByRole("heading", { level: 1 })).toHaveText("Repair estimate");
    await expect(owner.getByText(/Warranty cover is not guaranteed/)).toBeVisible();
    for (const [route, price] of [["Manufacturer-authorised repair", "500"], ["Independent repair", "800"]] as const) {
      const section = owner.getByRole("region", { name: route });
      await section.getByText("Add a line to this option").click();
      await section.getByLabel("Description").fill("Gas refill");
      await section.getByLabel("Price each (₹)").fill(price);
      await section.getByRole("button", { name: "Add line" }).click();
      await expect(section.getByText("Gas refill")).toBeVisible();
    }
    await owner.getByRole("button", { name: "Mark as offered" }).click();
    await expect(owner.getByText("Status: Offered to customer")).toBeVisible();

    await owner.getByLabel("Option chosen (if accepted)").selectOption("independent");
    await owner.getByRole("button", { name: "Save decision" }).click();
    await expect(owner.getByRole("main").getByRole("alert")).toBeVisible();
    await owner.getByLabel("How did the customer agree?").fill("Told me in person");
    await owner.getByLabel(/I explained the warranty note/).check();
    await owner.getByRole("button", { name: "Save decision" }).click();
    await expect(owner.getByText("Status: Accepted")).toBeVisible();
    await expect(owner.getByText("Customer chose: Independent repair")).toBeVisible();

    await technician.goto(url);
    await expect(technician.getByText("Estimate and invoice")).toHaveCount(0);
    await technician.goto("/invoices");
    await expect(technician.getByRole("heading", { name: "Invoices and payments" })).toHaveCount(0);
    await technician.goto(url);
    for (const [button, status] of [["Start travelling", "En route"], ["I have arrived", "Arrived"], ["Start work", "In progress"], ["Mark work completed", "Completed"]] as const) {
      await technician.getByRole("button", { name: button }).click();
      await expect(technician.getByText(`Status: ${status}`)).toBeVisible();
    }

    await owner.goto(url);
    await owner.getByRole("button", { name: "Create invoice" }).click();
    await expect(owner.getByRole("heading", { level: 1 })).toHaveText("Draft invoice");
    await expect(owner.getByText("Gas refill")).toBeVisible();
    await owner.getByRole("button", { name: "Issue invoice" }).click();
    await owner.getByLabel(/I have checked the lines/).check();
    await owner.getByRole("button", { name: "Issue invoice" }).click();
    await expect(owner.getByRole("heading", { level: 1 })).toHaveText(/^INV\/\d{4}\/\d{5}$/);
    const balance = owner.getByText("Balance due", { exact: true }).locator("..");
    await expect(balance).toContainText(/₹800\.00/);
    await expect(owner.getByRole("img", { name: "UPI payment QR code" })).toBeVisible();

    await owner.getByLabel("Amount received (₹)").fill("2000");
    await owner.getByRole("button", { name: "Record payment" }).click();
    await expect(owner.getByRole("main").getByRole("alert")).toContainText("more than the balance");
    await owner.getByLabel("Amount received (₹)").fill("300");
    await owner.getByRole("button", { name: "Record payment" }).click();
    await expect(balance).toContainText(/₹500\.00/);
    await owner.getByLabel("Amount received (₹)").fill("500");
    await owner.getByRole("button", { name: "Record payment" }).click();
    await expect(balance).toContainText(/₹0\.00/);
    await owner.goto(url);
    await expect(owner.getByText("Status: Paid")).toBeVisible();
  });

  await test.step("claims, AMC and alerts", async () => {
    await owner.goto("/products");
    await owner.getByRole("link", { name: /Voltas 183V/ }).click();
    await owner.getByRole("link", { name: "Start a manufacturer claim" }).click();
    await owner.getByLabel("What is the fault? (optional)").fill("Compressor not starting");
    await owner.getByRole("button", { name: "Save claim" }).click();
    await expect(owner.getByRole("heading", { level: 1 })).toHaveText("Manufacturer claim");
    await expect(owner.getByText("Draft, not sent yet").first()).toBeVisible();

    await owner.getByLabel("What happened?").selectOption("submitted");
    await owner.getByRole("button", { name: "Save update" }).click();
    await expect(owner.getByRole("main").getByRole("alert")).toContainText("claim number");
    await owner.getByLabel("Manufacturer's claim number").fill("MFR-778");
    await owner.getByRole("button", { name: "Save update" }).click();
    await expect(owner.getByText("Submitted to the manufacturer").first()).toBeVisible();
    await owner.getByLabel("What happened?").selectOption("approved");
    await owner.getByRole("button", { name: "Save update" }).click();
    await expect(owner.getByText(/does not change any estimate or invoice/)).toBeVisible();
    await expect(owner.getByLabel("What happened?")).toHaveCount(0);

    const day = (offset: number) => new Date(Date.now() + 19_800_000 + offset * 86_400_000).toISOString().slice(0, 10);
    await owner.goto("/products");
    await owner.getByRole("link", { name: /Voltas 183V/ }).click();
    await owner.getByRole("link", { name: "Add an AMC" }).click();
    await owner.getByLabel("Starts on").fill(day(-80));
    await owner.getByLabel("Price (₹)").fill("4500");
    await owner.getByRole("button", { name: "Create AMC" }).click();
    await expect(owner.getByRole("heading", { level: 1 })).toHaveText("AMC contract");
    await expect(owner.getByRole("button", { name: "Create job" })).toHaveCount(2);

    await owner.goto("/reminders");
    await expect(owner.getByText("AMC visit due: Voltas 183V")).toBeVisible();
    await owner.getByRole("button", { name: "Dismiss" }).click();
    await expect(owner.getByText("Nothing needs attention today.")).toBeVisible();
    await owner.reload();
    await expect(owner.getByText("Nothing needs attention today.")).toBeVisible();

    await owner.goto("/amc");
    await owner.getByRole("link", { name: /Voltas 183V/ }).click();
    await owner.getByRole("button", { name: "Create job" }).first().click();
    await expect(owner.getByRole("heading", { level: 1 })).toContainText("KS-");
    await expect(owner.getByText("AMC maintenance visit 1 of 2")).toBeVisible();
    await owner.goBack();
    await owner.reload();
    await expect(owner.getByRole("button", { name: "Create job" })).toHaveCount(1);

    await owner.getByLabel("Amount received (₹)").fill("9000");
    await owner.getByRole("button", { name: "Mark as paid" }).click();
    await expect(owner.getByRole("main").getByRole("alert")).toContainText("not more than the AMC price");
    await owner.getByLabel("Amount received (₹)").fill("4500");
    await owner.getByRole("button", { name: "Mark as paid" }).click();
    await expect(owner.getByText(/Marked paid ₹4,500\.00/)).toBeVisible();

    for (const path of ["/claims", "/amc", "/reminders"]) {
      await technician.goto(path);
      await expect(technician.getByRole("heading", { level: 1 })).not.toHaveText(/Manufacturer claims|AMC contracts|Alerts/);
    }
  });

  await test.step("messages respect consent and the inbox never changes it", async () => {
    await owner.goto("/messages");
    await expect(owner.getByRole("heading", { level: 1 })).toHaveText("Messages");
    await expect(owner.getByText(/Not sent \(customer opted out\)/).first()).toBeVisible();
    await expect(owner.getByText("Simulated: never reached a real phone")).toHaveCount(0);

    await owner.goto("/inbox");
    await owner.getByText("Test the inbox with a made-up message").click();
    await owner.getByLabel("Customer's mobile number").fill("98765 43210");
    await owner.getByLabel("Message").fill("SUBSCRIBE");
    await owner.getByRole("button", { name: "Add test message" }).click();
    await expect(owner.getByText("simulated test").first()).toBeVisible();
    await owner.getByRole("button", { name: "Mark as done" }).first().click();
    await owner.goto("/customers?q=agarwal");
    await owner.getByRole("main").getByRole("link", { name: /Agarwal(?! Junior)/ }).first().click({ timeout: 15_000 });
    await expect(owner.getByText(/WhatsApp · Service updates: Withdrawn/)).toBeVisible();

    for (const path of ["/messages", "/inbox"]) {
      await technician.goto(path);
      await expect(technician.getByRole("heading", { level: 1 })).not.toHaveText(/Messages|Inbox/);
    }
  });

  await test.step("downloads, erasure and the money tiles", async () => {
    await owner.goto("/dashboard");
    await expect(owner.getByText("To collect")).toBeVisible();
    await expect(owner.getByText("Received this month")).toBeVisible();
    await expect(technician.getByText("To collect")).toHaveCount(0);
    await technician.goto("/dashboard");
    await expect(technician.getByText("To collect")).toHaveCount(0);

    const csv = await owner.request.get("/api/export/customers");
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(await csv.text()).toContain("Agarwal");
    expect((await owner.request.get("/api/export/invoices")).status()).toBe(200);
    expect((await owner.request.get("/api/export/nothing")).status()).toBe(404);
    expect((await technician.request.get("/api/export/customers")).status()).toBe(403);
    expect((await viewer.request.get("/api/export/customers")).status()).toBe(403);

    await owner.goto("/customers?q=junior");
    await owner.getByRole("main").getByRole("link", { name: /Agarwal Junior/ }).click();
    const download = await owner.getByRole("link", { name: /Download everything we hold/ }).getAttribute("href");
    const data = await owner.request.get(download!);
    expect(data.status()).toBe(200);
    expect((await data.json()).customer.name).toBe("Agarwal Junior");
    await manager.goto(new URL(owner.url()).pathname);
    await expect(manager.getByRole("heading", { name: "Agarwal Junior" })).toBeVisible();
    await expect(manager.getByText("Erase this customer")).toHaveCount(0);
    await owner.getByText("Erase this customer").click();
    await owner.getByLabel("Type the customer's name to confirm").fill("wrong");
    await owner.getByRole("button", { name: "Erase permanently" }).click();
    await expect(owner.getByRole("alert").filter({ hasText: "exactly" })).toBeVisible();
    await owner.getByLabel("Type the customer's name to confirm").fill("Agarwal Junior");
    await owner.getByRole("button", { name: "Erase permanently" }).click();
    await expect(owner).toHaveURL(/\/customers$/);
    await owner.goto("/customers?q=junior");
    await expect(owner.getByText("Agarwal Junior")).toHaveCount(0);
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
