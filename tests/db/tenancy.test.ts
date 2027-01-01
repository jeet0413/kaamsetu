import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";
import { lineTax, totals } from "@/features/billing/money";
import { warrantyEndDate } from "@/features/warranty/eligibility";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const adminUrl = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:5432/postgres";
const dbName = `kaamsetu_test_${Date.now()}`;
const url = new URL(adminUrl);
url.pathname = `/${dbName}`;

let db: pg.Client;

async function as<T extends pg.QueryResultRow>(user: string | null, sql: string, params: unknown[] = []) {
  await db.query("begin");
  try {
    await db.query(`set local role ${user ? "authenticated" : "anon"}`);
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user ?? ""]);
    const result = await db.query<T>(sql, params);
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

const emailOf = (id: string) => `${id}@example.com`;

async function newUser(confirmed = true) {
  const id = randomUUID();
  await db.query("insert into auth.users values ($1, $2, case when $3 then now() end)", [id, emailOf(id), confirmed]);
  return id;
}

async function newBusiness(name: string) {
  const owner = await newUser();
  const { rows } = await as<{ id: string }>(owner, "select public.create_business($1, 'Owner', 'Main') as id", [name]);
  return { owner, id: rows[0]!.id };
}

async function addMember(business: { id: string; owner: string }, role: string) {
  const user = await newUser();
  await as(user, "select public.accept_invitation($1)", [await invite(business, emailOf(user), role)]);
  return user;
}

async function invite(business: { id: string; owner: string }, email: string, role: string) {
  const { rows } = await as<{ token: string }>(business.owner, "select public.create_invitation($1,$2,'Staff',$3::member_role) as token", [business.id, email, role]);
  return rows[0]!.token;
}

async function addCustomer(user: string, businessId: string, name = "Customer") {
  const { rows } = await as<{ id: string }>(user, "insert into customers (business_id, name, phone) values ($1,$2,'+919876543210') returning id", [businessId, name]);
  return rows[0]!.id;
}

async function addJob(user: string, businessId: string, customerId: string, assignee: string | null = null) {
  const { rows } = await as<{ id: string; reference: string; status: string }>(
    user,
    "insert into service_requests (business_id, customer_id, complaint, assigned_to, reference) values ($1,$2,'AC not cooling',$3,'ignored') returning id, reference, status",
    [businessId, customerId, assignee],
  );
  return rows[0]!;
}

let a: Awaited<ReturnType<typeof newBusiness>>;
let b: Awaited<ReturnType<typeof newBusiness>>;
let manager: string;
let technician: string;
let viewer: string;
let customerA: string;
let customerB: string;

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`create database ${dbName}`);
  await admin.end();
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  await db.query(readFileSync("tests/db/supabase-shim.sql", "utf8"));
  for (const file of readdirSync("supabase/migrations").sort()) {
    await db.query(readFileSync(`supabase/migrations/${file}`, "utf8"));
  }
  a = await newBusiness("Alpha Cooling");
  b = await newBusiness("Beta RO Care");
  manager = await addMember(a, "manager");
  technician = await addMember(a, "technician");
  viewer = await addMember(a, "viewer");
  customerA = await addCustomer(a.owner, a.id, "Agarwal");
  customerB = await addCustomer(b.owner, b.id, "Beta customer");
});

afterAll(async () => {
  await db?.end();
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`drop database if exists ${dbName} with (force)`);
  await admin.end();
});

const count = async (user: string, table: string, businessId: string) =>
  (await as(user, `select 1 from ${table} where business_id = $1`, [businessId])).rowCount;

describe("tenant isolation", () => {
  it("has row level security on every public table", async () => {
    const { rows } = await db.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity");
    expect(rows).toEqual([]);
  });

  it("hides another business's rows", async () => {
    for (const table of ["customers", "branches", "memberships", "audit_logs"]) {
      expect(await count(b.owner, table, a.id), table).toBe(0);
      expect(await count(a.owner, table, a.id), table).toBeGreaterThan(0);
    }
    expect((await as(b.owner, "select 1 from businesses where id = $1", [a.id])).rowCount).toBe(0);
  });

  it("blocks cross-business writes", async () => {
    await expect(addCustomer(b.owner, a.id)).rejects.toThrow(/row-level security/);
    expect((await as(b.owner, "update customers set name = 'x' where id = $1", [customerA])).rowCount).toBe(0);
    expect((await as(b.owner, "delete from customers where id = $1", [customerA])).rowCount).toBe(0);
    await expect(as(b.owner, "insert into memberships (business_id, user_id, role, display_name) values ($1,$2,'owner','x')", [a.id, b.owner])).rejects.toThrow(/permission denied/);
  });

  it("rejects references to another business's records", async () => {
    await expect(addJob(a.owner, a.id, customerB)).rejects.toThrow(/foreign key/);
    await expect(addJob(a.owner, a.id, customerA, b.owner)).rejects.toThrow(/must be an active/);
  });

  it("does not let a row move between businesses", async () => {
    await expect(as(a.owner, "update customers set business_id = $1 where id = $2", [b.id, customerA])).rejects.toThrow(/cannot be changed|row-level security/);
  });

  it("gives anonymous visitors no access", async () => {
    await expect(as(null, "select * from customers")).rejects.toThrow(/permission denied/);
    await expect(as(null, "select public.create_business('Zed','Z','Main')")).rejects.toThrow(/permission denied/);
  });
});

describe("roles", () => {
  it("lets a manager manage customers but not settings or staff", async () => {
    await expect(addCustomer(manager, a.id)).resolves.toBeTruthy();
    expect((await as(manager, "update businesses set name = 'Hacked' where id = $1", [a.id])).rowCount).toBe(0);
    await expect(addMember({ id: a.id, owner: manager }, "viewer")).rejects.toThrow(/Only an owner/);
    expect((await as(manager, "update memberships set role = 'owner' where user_id = $1", [manager])).rowCount).toBe(0);
    expect(await count(manager, "audit_logs", a.id)).toBe(0);
  });

  it("keeps a viewer read-only", async () => {
    expect(await count(viewer, "customers", a.id)).toBeGreaterThan(0);
    await expect(addCustomer(viewer, a.id)).rejects.toThrow(/row-level security/);
    expect((await as(viewer, "update customers set name = 'x' where id = $1", [customerA])).rowCount).toBe(0);
  });

  it("shows a technician only assigned jobs and their customers", async () => {
    const other = await addCustomer(a.owner, a.id, "Unrelated");
    await addJob(a.owner, a.id, other);
    const mine = await addJob(a.owner, a.id, customerA, technician);
    expect((await as(technician, "select id from service_requests")).rows).toEqual([{ id: mine.id }]);
    expect((await as(technician, "select id from customers")).rows).toEqual([{ id: customerA }]);
    expect((await as(technician, "update service_requests set status = 'cancelled' where id = $1", [mine.id])).rowCount).toBe(0);
  });

  it("removes access when a membership is deactivated", async () => {
    const leaver = await addMember(a, "manager");
    await as(a.owner, "update memberships set active = false where user_id = $1", [leaver]);
    expect(await count(leaver, "customers", a.id)).toBe(0);
  });

  it("always keeps one owner and never deletes memberships", async () => {
    await expect(as(a.owner, "update memberships set role = 'viewer' where user_id = $1", [a.owner])).rejects.toThrow(/at least one active owner/);
    await expect(as(a.owner, "delete from memberships where user_id = $1", [a.owner])).rejects.toThrow(/permission denied/);
  });

  it("allows one business per account at onboarding", async () => {
    await expect(as(a.owner, "select public.create_business('Second','Owner','Main')")).rejects.toThrow(/already belongs/);
  });
});

describe("invitations", () => {
  const accept = (user: string, token: string) => as(user, "select public.accept_invitation($1)", [token]);

  it("needs the invited, confirmed email, and works once", async () => {
    const invited = await newUser();
    const token = await invite(a, emailOf(invited).toUpperCase(), "technician");
    await expect(accept(await newUser(), token)).rejects.toThrow(/not valid/);
    await accept(invited, token);
    await expect(accept(invited, token)).rejects.toThrow(/not valid/);
    const unconfirmed = await newUser(false);
    await expect(accept(unconfirmed, await invite(a, emailOf(unconfirmed), "viewer"))).rejects.toThrow(/not valid/);
  });

  it("refuses revoked, replaced and expired links", async () => {
    const user = await newUser();
    const first = await invite(a, emailOf(user), "viewer");
    const second = await invite(a, emailOf(user), "manager");
    await expect(accept(user, first)).rejects.toThrow(/not valid/);
    const { rows } = await as<{ id: string }>(a.owner, "select id from invitations where email = $1 and revoked_at is null", [emailOf(user)]);
    await expect(as(b.owner, "select public.revoke_invitation($1)", [rows[0]!.id])).rejects.toThrow(/not found/);
    await db.query("update invitations set expires_at = now() where id = $1", [rows[0]!.id]);
    await expect(accept(user, second)).rejects.toThrow(/not valid/);
  });

  it("cannot make owners, cross businesses, or expose token hashes", async () => {
    await expect(invite(a, "x@example.com", "owner")).rejects.toThrow(/check constraint/);
    await expect(invite({ id: a.id, owner: b.owner }, "x@example.com", "viewer")).rejects.toThrow(/Only an owner/);
    await expect(as(a.owner, "select token_hash from invitations")).rejects.toThrow(/permission denied/);
    expect(await count(b.owner, "invitations", a.id)).toBe(0);
    await expect(accept(b.owner, await invite(a, emailOf(b.owner), "viewer"))).rejects.toThrow(/already belongs/);
  });

  it("lets a removed person be invited back", async () => {
    const user = await addMember(a, "viewer");
    await as(a.owner, "update memberships set active = false where user_id = $1", [user]);
    await accept(user, await invite(a, emailOf(user), "manager"));
    expect((await as(user, "select role from memberships where user_id = $1", [user])).rows).toEqual([{ role: "manager" }]);
  });
});

describe("repair jobs", () => {
  const schedule = (user: string, jobId: string, assignee: string) =>
    as(user, "select public.schedule_job($1,$2,now() + interval '1 day')", [jobId, assignee]);
  const setStatus = (user: string, jobId: string, status: string, note: string | null = null) =>
    as(user, "select public.set_job_status($1,$2::job_status,$3)", [jobId, status, note]);

  it("lets managers schedule, but only to active staff of the same business", async () => {
    const job = await addJob(manager, a.id, customerA);
    await expect(schedule(viewer, job.id, technician)).rejects.toThrow(/Job not found/);
    await expect(schedule(technician, job.id, technician)).rejects.toThrow(/Job not found/);
    await expect(schedule(b.owner, job.id, technician)).rejects.toThrow(/Job not found/);
    await expect(schedule(manager, job.id, viewer)).rejects.toThrow(/must be an active/);
    await expect(schedule(manager, job.id, b.owner)).rejects.toThrow(/must be an active/);
    await schedule(manager, job.id, technician);
    expect((await as(manager, "select status from service_requests where id = $1", [job.id])).rows).toEqual([{ status: "scheduled" }]);
  });

  it("lets a technician progress only their own job, and records history", async () => {
    const mine = await addJob(a.owner, a.id, customerA);
    const theirs = await addJob(a.owner, a.id, customerA);
    await schedule(a.owner, mine.id, technician);
    await schedule(a.owner, theirs.id, manager);
    await setStatus(technician, mine.id, "en_route", "Leaving now");
    await expect(setStatus(technician, theirs.id, "en_route")).rejects.toThrow(/cannot make this change/);
    await expect(setStatus(technician, mine.id, "cancelled")).rejects.toThrow(/cannot make this change/);
    await expect(setStatus(technician, mine.id, "scheduled")).rejects.toThrow(/cannot make this change/);
    const events = await as(technician, "select status, note from job_events where job_id = $1 order by id", [mine.id]);
    expect(events.rows).toEqual([{ status: "requested", note: null }, { status: "scheduled", note: null }, { status: "en_route", note: "Leaving now" }]);
    expect((await as(technician, "select 1 from job_events where job_id = $1", [theirs.id])).rowCount).toBe(0);
  });

  it("does not let another business or a viewer change a job", async () => {
    const job = await addJob(a.owner, a.id, customerA);
    await expect(setStatus(b.owner, job.id, "cancelled")).rejects.toThrow(/Job not found/);
    await expect(setStatus(viewer, job.id, "cancelled")).rejects.toThrow(/cannot make this change/);
    await setStatus(a.owner, job.id, "cancelled", "Customer changed their mind");
  });
});

describe("integrity", () => {
  it("numbers jobs per business and starts them as requested", async () => {
    const c = await newBusiness("Gamma");
    const cust = await addCustomer(c.owner, c.id);
    const first = await addJob(c.owner, c.id, cust);
    const second = await addJob(c.owner, c.id, cust);
    expect(first.reference).toMatch(/^KS-\d{8}-001$/);
    expect(second.reference).toMatch(/-002$/);
    expect(first.status).toBe("requested");
  });

  it("enforces the job status order", async () => {
    const job = await addJob(a.owner, a.id, customerA);
    const move = (status: string) => as(a.owner, "select public.set_job_status($1, $2::job_status)", [job.id, status]);
    await expect(move("completed")).rejects.toThrow(/Invalid job status/);
    await expect(move("scheduled")).rejects.toThrow(/needs a technician/);
    await as(a.owner, "select public.schedule_job($1,$2,now() + interval '1 day')", [job.id, technician]);
    for (const s of ["en_route", "arrived", "in_progress", "completed"]) await move(s);
    await expect(move("cancelled")).rejects.toThrow(/Invalid job status/);
    await expect(move("paid")).rejects.toThrow(/recorded on the invoice/);
  });

  it("rejects a duplicate serial for the same brand", async () => {
    const add = () => as(a.owner, "insert into products (business_id, customer_id, brand, model, serial_number) values ($1,$2,'Voltas','183V','SN1')", [a.id, customerA]);
    await add();
    await expect(add()).rejects.toThrow(/duplicate key/);
  });

  it("stores appliances this business did not sell, with unknown sale facts", async () => {
    const { rows } = await as(a.owner, "insert into products (business_id, customer_id, brand, model, sold_by_business, warranty_type) values ($1,$2,'LG','Split',false,'none') returning proof_on_file, purchase_date, warranty_months", [a.id, customerA]);
    expect(rows[0]).toEqual({ proof_on_file: false, purchase_date: null, warranty_months: null });
  });

  it("keeps audit and consent history append-only, without personal values", async () => {
    await as(a.owner, "update customers set name = 'Renamed' where id = $1", [customerA]);
    const { rows } = await as(a.owner, "select changed_fields from audit_logs where entity = 'customers' and action = 'UPDATE' and entity_id = $1", [customerA]);
    expect(rows[0]!.changed_fields).toEqual(["name"]);
    await expect(as(a.owner, "delete from audit_logs")).rejects.toThrow(/permission denied/);
    await as(a.owner, "insert into consent_events (business_id, customer_id, channel, purpose, granted, source) values ($1,$2,'whatsapp','service',true,'counter form')", [a.id, customerA]);
    await expect(as(a.owner, "update consent_events set granted = false")).rejects.toThrow(/permission denied/);
  });
});

async function completedJob(business: typeof a, customer: string) {
  const job = await addJob(business.owner, business.id, customer);
  await as(business.owner, "select public.schedule_job($1,$2,now() + interval '1 hour')", [job.id, business.owner]);
  for (const status of ["en_route", "arrived", "in_progress", "completed"]) {
    await as(business.owner, "select public.set_job_status($1,$2::job_status)", [job.id, status]);
  }
  return job.id;
}

const jobStatus = async (id: string) => (await db.query("select status from service_requests where id = $1", [id])).rows[0].status as string;

describe("estimates", () => {
  const newEstimate = async (user: string, jobId: string, businessId = a.id) =>
    (await as<{ id: string }>(user, "insert into estimates (business_id, job_id) values ($1,$2) returning id", [businessId, jobId])).rows[0]!.id;
  const addLine = (user: string, estimateId: string, route: string, price = 50000, businessId = a.id) =>
    as(user, "insert into estimate_lines (business_id, estimate_id, route, kind, description, quantity, unit_price_paise, gst_rate_percent) values ($1,$2,$3::repair_route,'part','Compressor',1,$4,18)", [businessId, estimateId, route, price]);
  const decide = (user: string, id: string, decision: string, route: string | null, note: string | null, ack: boolean) =>
    as(user, "select public.decide_estimate($1,$2,$3::repair_route,$4,$5)", [id, decision, route, note, ack]);

  it("is only for open jobs, by owners and managers", async () => {
    const open = await addJob(a.owner, a.id, customerA);
    await expect(newEstimate(viewer, open.id)).rejects.toThrow(/row-level security|permission denied/);
    await expect(newEstimate(technician, open.id)).rejects.toThrow(/row-level security|permission denied/);
    await expect(newEstimate(b.owner, open.id, a.id)).rejects.toThrow(/row-level security/);
    await expect(newEstimate(a.owner, await completedJob(a, customerA))).rejects.toThrow(/open jobs/);
    await expect(newEstimate(manager, open.id)).resolves.toBeTruthy();
  });

  it("follows draft, offered, decided, with the disclosure recorded", async () => {
    const job = await addJob(a.owner, a.id, customerA);
    const id = await newEstimate(a.owner, job.id);
    await expect(as(a.owner, "select public.offer_estimate($1)", [id])).rejects.toThrow(/at least one line/);
    await addLine(a.owner, id, "authorised");
    await addLine(a.owner, id, "independent", 30000);
    await as(a.owner, "select public.offer_estimate($1)", [id]);
    await expect(addLine(a.owner, id, "independent")).rejects.toThrow(/cannot be changed/);
    await expect(decide(a.owner, id, "accepted", "independent", "Agreed on call", false)).rejects.toThrow(/warranty disclosure/);
    await expect(decide(a.owner, id, "accepted", "independent", "", true)).rejects.toThrow(/how the customer agreed/);
    await expect(decide(viewer, id, "accepted", "independent", "ok ok", true)).rejects.toThrow(/Estimate not found/);
    await decide(a.owner, id, "accepted", "independent", "Agreed on WhatsApp call", true);
    const row = (await as(a.owner, "select status, chosen_route, disclosure_acknowledged from estimates where id = $1", [id])).rows[0];
    expect(row).toEqual({ status: "accepted", chosen_route: "independent", disclosure_acknowledged: true });
    await expect(decide(a.owner, id, "declined", null, null, false)).rejects.toThrow(/Only an offered/);
  });

  it("hides estimates from technicians and other businesses", async () => {
    expect(await count(technician, "estimates", a.id)).toBe(0);
    expect(await count(b.owner, "estimates", a.id)).toBe(0);
  });
});

describe("invoices and payments", () => {
  let gstBusiness: Awaited<ReturnType<typeof newBusiness>>;
  let gstCustomer: string;
  const upd = (user: string, sql: string, params: unknown[]) => as(user, sql, params);
  const call = (user: string, sql: string, params: unknown[] = []) => as<{ r: string }>(user, `select ${sql} as r`, params);
  const addInvoiceLine = (user: string, businessId: string, invoiceId: string, qty: number, price: number, rate: number) =>
    as(user, "insert into invoice_lines (business_id, invoice_id, description, quantity, unit_price_paise, gst_rate_percent) values ($1,$2,'Service',$3,$4,$5)", [businessId, invoiceId, qty, price, rate]);

  beforeAll(async () => {
    gstBusiness = await newBusiness("Gst Repairs");
    await upd(gstBusiness.owner, "update businesses set gstin = '27AAPFU0939F1ZV', address = '1 Main Road, Pune', upi_id = 'shop@okbank' where id = $1", [gstBusiness.id]);
    gstCustomer = await addCustomer(gstBusiness.owner, gstBusiness.id, "Gst customer");
  });

  it("creates a draft only from a completed job, copying the accepted option", async () => {
    const open = await addJob(gstBusiness.owner, gstBusiness.id, gstCustomer);
    await expect(call(gstBusiness.owner, "public.create_invoice_from_job($1)", [open.id])).rejects.toThrow(/completed job/);
    const jobId = await completedJob(gstBusiness, gstCustomer);
    await expect(call(b.owner, "public.create_invoice_from_job($1)", [jobId])).rejects.toThrow(/Job not found/);
    const id = (await call(gstBusiness.owner, "public.create_invoice_from_job($1)", [jobId])).rows[0]!.r;
    await expect(call(gstBusiness.owner, "public.create_invoice_from_job($1)", [jobId])).rejects.toThrow(/already has an invoice/);
    expect((await as(gstBusiness.owner, "select status, customer_name from invoices where id = $1", [id])).rows[0]).toEqual({ status: "draft", customer_name: "Gst customer" });
  });

  it("issues with consecutive numbers, exact totals, and then freezes", async () => {
    const make = async () => {
      const jobId = await completedJob(gstBusiness, gstCustomer);
      return { jobId, id: (await call(gstBusiness.owner, "public.create_invoice_from_job($1)", [jobId])).rows[0]!.r };
    };
    const one = await make();
    await expect(call(gstBusiness.owner, "public.issue_invoice($1)", [one.id])).rejects.toThrow(/at least one line/);
    const lines = [{ quantity: 3, unitPricePaise: 33333, gstRatePercent: 18 }, { quantity: 1, unitPricePaise: 1999, gstRatePercent: 5 }, { quantity: 7, unitPricePaise: 101, gstRatePercent: 40 }];
    for (const l of lines) await addInvoiceLine(gstBusiness.owner, gstBusiness.id, one.id, l.quantity, l.unitPricePaise, l.gstRatePercent);
    const sqlTax = (await as(gstBusiness.owner, "select tax_paise::int as t from invoice_lines where invoice_id = $1 order by quantity", [one.id])).rows.map((r) => r.t as number);
    expect(sqlTax.sort()).toEqual(lines.map(lineTax).sort());
    const number = (await call(gstBusiness.owner, "public.issue_invoice($1)", [one.id])).rows[0]!.r;
    expect(number).toMatch(/^INV\/\d{4}\/00001$/);
    expect(number.length).toBeLessThanOrEqual(16);
    const row = (await as(gstBusiness.owner, "select subtotal_paise::int s, tax_paise::int t, total_paise::int g from invoices where id = $1", [one.id])).rows[0];
    const expected = totals(lines);
    expect(row).toEqual({ s: expected.subtotal, t: expected.tax, g: expected.total });
    expect(await jobStatus(one.jobId)).toBe("invoiced");
    await expect(addInvoiceLine(gstBusiness.owner, gstBusiness.id, one.id, 1, 100, 18)).rejects.toThrow(/cannot be changed/);
    await expect(as(gstBusiness.owner, "delete from invoices where id = $1", [one.id])).resolves.toMatchObject({ rowCount: 0 });
    const two = await make();
    await addInvoiceLine(gstBusiness.owner, gstBusiness.id, two.id, 1, 100, 0);
    expect((await call(gstBusiness.owner, "public.issue_invoice($1)", [two.id])).rows[0]!.r).toMatch(/00002$/);
  });

  it("will not issue without an address, or charge GST without a GSTIN", async () => {
    const jobId = await completedJob(a, customerA);
    const id = (await call(a.owner, "public.create_invoice_from_job($1)", [jobId])).rows[0]!.r;
    await addInvoiceLine(a.owner, a.id, id, 1, 1000, 18);
    await expect(call(a.owner, "public.issue_invoice($1)", [id])).rejects.toThrow(/business address/);
    await upd(a.owner, "update businesses set address = '2 Lane' where id = $1", [a.id]);
    await expect(call(a.owner, "public.issue_invoice($1)", [id])).rejects.toThrow(/without a GSTIN/);
  });

  it("records part payments, blocks overpayment, and settles the job", async () => {
    const jobId = await completedJob(gstBusiness, gstCustomer);
    const id = (await call(gstBusiness.owner, "public.create_invoice_from_job($1)", [jobId])).rows[0]!.r;
    await addInvoiceLine(gstBusiness.owner, gstBusiness.id, id, 1, 10000, 18);
    await call(gstBusiness.owner, "public.issue_invoice($1)", [id]);
    const pay = (user: string, amount: number) => call(user, "public.record_payment($1,$2,'upi','UTR123')", [id, amount]);
    await expect(pay(technician, 100)).rejects.toThrow(/Invoice not found/);
    await expect(pay(gstBusiness.owner, 0)).rejects.toThrow(/above zero/);
    await expect(pay(gstBusiness.owner, 11801)).rejects.toThrow(/more than the balance/);
    const first = (await pay(gstBusiness.owner, 5000)).rows[0]!.r;
    expect(await jobStatus(jobId)).toBe("invoiced");
    await pay(gstBusiness.owner, 6800);
    expect(await jobStatus(jobId)).toBe("paid");
    await expect(pay(gstBusiness.owner, 1)).rejects.toThrow(/more than the balance/);
    await expect(call(gstBusiness.owner, "public.void_invoice($1,'mistake')", [id])).rejects.toThrow(/Reverse the payments/);
    await expect(call(manager, "public.reverse_payment($1,'wrong amount')", [first])).rejects.toThrow(/Payment not found/);
    await call(gstBusiness.owner, "public.reverse_payment($1,'wrong amount')", [first]);
    expect(await jobStatus(jobId)).toBe("invoiced");
    await expect(as(gstBusiness.owner, "update payments set amount_paise = 1")).rejects.toThrow(/permission denied/);
  });

  it("lets only the owner cancel an unpaid invoice, which reopens billing", async () => {
    const jobId = await completedJob(gstBusiness, gstCustomer);
    const id = (await call(gstBusiness.owner, "public.create_invoice_from_job($1)", [jobId])).rows[0]!.r;
    await addInvoiceLine(gstBusiness.owner, gstBusiness.id, id, 1, 5000, 18);
    await call(gstBusiness.owner, "public.issue_invoice($1)", [id]);
    await expect(call(b.owner, "public.void_invoice($1,'nope nope')", [id])).rejects.toThrow(/Invoice not found/);
    await call(gstBusiness.owner, "public.void_invoice($1,'Wrong customer')", [id]);
    expect(await jobStatus(jobId)).toBe("completed");
    await expect(call(gstBusiness.owner, "public.create_invoice_from_job($1)", [jobId])).resolves.toBeTruthy();
  });

  it("settles a zero-value invoice immediately and keeps money private from technicians", async () => {
    const jobId = await completedJob(gstBusiness, gstCustomer);
    const id = (await call(gstBusiness.owner, "public.create_invoice_from_job($1)", [jobId])).rows[0]!.r;
    await addInvoiceLine(gstBusiness.owner, gstBusiness.id, id, 1, 0, 0);
    await call(gstBusiness.owner, "public.issue_invoice($1)", [id]);
    expect(await jobStatus(jobId)).toBe("paid");
    await expect(call(gstBusiness.owner, "public.set_job_status($1,'completed')", [jobId])).rejects.toThrow(/recorded on the invoice/);
    expect(await count(technician, "invoices", a.id)).toBe(0);
    expect(await count(b.owner, "payments", gstBusiness.id)).toBe(0);
  });
});

describe("claims, AMC and reminders", () => {
  let rb: Awaited<ReturnType<typeof newBusiness>>;
  let rbManager: string;
  let rbTechnician: string;
  let cust: string;
  const call = (user: string, sql: string, params: unknown[] = []) => as<{ r: string }>(user, `select ${sql} as r`, params);
  const addProduct = async (purchase: string | null, months: number | null, extended = 0, customer = cust, owner = rb) =>
    (await as<{ id: string }>(owner.owner, "insert into products (business_id, customer_id, brand, model, purchase_date, warranty_months, extended_warranty_months) values ($1,$2,'Voltas','183V',$3,$4,$5) returning id", [owner.id, customer, purchase, months, extended])).rows[0]!.id;
  const due = (today: string, owner = rb.owner) =>
    as<{ kind: string; subject_id: string; period_key: string; due_on: string; amount_paise: string | null }>(owner, "select kind, subject_id, period_key, due_on::text, amount_paise from public.due_reminders($1, $2::date)", [rb.id, today]);
  const kinds = async (today: string) => (await due(today)).rows.map((r) => r.kind);

  beforeAll(async () => {
    rb = await newBusiness("Reminder Repairs");
    rbManager = await addMember(rb, "manager");
    rbTechnician = await addMember(rb, "technician");
    cust = await addCustomer(rb.owner, rb.id, "Reminder customer");
    await as(rb.owner, "update businesses set address = '3 Road, Pune' where id = $1", [rb.id]);
  });

  it("computes the last covered day exactly as the app does", async () => {
    for (const [date, months] of [["2025-12-21", 12], ["2026-01-31", 1], ["2024-02-29", 12], ["2026-03-31", 6], ["2026-06-01", 12], ["2026-01-01", 36], ["2027-12-30", 2]] as const) {
      const { rows } = await db.query<{ d: string }>("select private.warranty_end($1::date, $2)::text as d", [date, months]);
      expect(rows[0]!.d, `${date} + ${months}`).toBe(warrantyEndDate(date, months));
    }
  });

  describe("claims", () => {
    let product: string;
    beforeAll(async () => { product = await addProduct("2026-06-01", 12); });

    it("tracks a claim through its allowed steps and keeps the history", async () => {
      const id = (await call(rbManager, "public.create_claim($1, null, null, 'Compressor fault')", [product])).rows[0]!.r;
      await expect(call(rbManager, "public.set_claim_status($1,'approved')", [id])).rejects.toThrow(/cannot be changed/);
      await expect(call(rbManager, "public.set_claim_status($1,'submitted')", [id])).rejects.toThrow(/claim number/);
      await call(rbManager, "public.set_claim_status($1,'submitted','MFR-778','Sent by email')", [id]);
      const row = (await as(rbManager, "select status, claim_reference, submitted_on is not null as dated from warranty_claims where id = $1", [id])).rows[0];
      expect(row).toEqual({ status: "submitted", claim_reference: "MFR-778", dated: true });
      await call(rbManager, "public.set_claim_status($1,'rejected',null,'Out of scope')", [id]);
      await call(rbManager, "public.set_claim_status($1,'submitted')", [id]);
      await call(rbManager, "public.set_claim_status($1,'approved')", [id]);
      await expect(call(rbManager, "public.set_claim_status($1,'withdrawn')", [id])).rejects.toThrow(/cannot be changed/);
      const history = (await as<{ status: string }>(rb.owner, "select status from claim_events where claim_id = $1 order by created_at, id", [id])).rows.map((r) => r.status);
      expect(history).toEqual(["draft", "submitted", "rejected", "submitted", "approved"]);
    });

    it("accepts only a job for the same appliance, and only from owners and managers", async () => {
      const other = await addProduct("2026-06-01", 12);
      const job = (await as<{ id: string }>(rb.owner, "insert into service_requests (business_id, customer_id, product_id, complaint, reference) values ($1,$2,$3,'AC fault','x') returning id", [rb.id, cust, product])).rows[0]!.id;
      await expect(call(rb.owner, "public.create_claim($1,$2)", [other, job])).rejects.toThrow(/not for this appliance/);
      await call(rb.owner, "public.create_claim($1,$2)", [product, job]);
      await expect(call(rbTechnician, "public.create_claim($1)", [product])).rejects.toThrow(/Appliance not found/);
      await expect(call(b.owner, "public.create_claim($1)", [product])).rejects.toThrow(/Appliance not found/);
      expect(await count(rbTechnician, "warranty_claims", rb.id)).toBe(0);
      expect(await count(b.owner, "warranty_claims", rb.id)).toBe(0);
      await expect(as(rb.owner, "insert into warranty_claims (business_id, product_id) values ($1,$2)", [rb.id, product])).rejects.toThrow();
    });
  });

  describe("AMC", () => {
    it("creates evenly spaced visits and refuses an overlapping contract", async () => {
      const product = await addProduct("2026-01-10", 12);
      const id = (await call(rb.owner, "public.create_amc_contract($1,'2027-01-01',12,2,300000,'Two visits')", [product])).rows[0]!.r;
      const c = (await as(rb.owner, "select end_date::text e, status from amc_contracts where id = $1", [id])).rows[0];
      expect(c).toEqual({ e: "2027-12-31", status: "active" });
      const visits = (await as<{ d: string }>(rb.owner, "select due_on::text d from amc_visits where contract_id = $1 order by due_on", [id])).rows.map((r) => r.d);
      expect(visits).toEqual(["2027-04-02", "2027-10-01"]);
      await expect(call(rb.owner, "public.create_amc_contract($1,'2027-12-31',12,1,1000)", [product])).rejects.toThrow(/already has an active AMC/);
      await call(rb.owner, "public.create_amc_contract($1,'2028-01-01',12,1,1000)", [product]);
      await expect(call(rbTechnician, "public.create_amc_contract($1,'2030-01-01',12,1,1000)", [product])).rejects.toThrow(/Appliance not found/);
      expect(await count(rbTechnician, "amc_visits", rb.id)).toBe(0);
    });

    it("turns a visit into one job, records payment once, and lets only the owner cancel", async () => {
      const product = await addProduct("2026-01-10", 12);
      const id = (await call(rbManager, "public.create_amc_contract($1,'2027-02-01',12,1,500000)", [product])).rows[0]!.r;
      const visit = (await as<{ id: string }>(rbManager, "select id from amc_visits where contract_id = $1", [id])).rows[0]!.id;
      const jobId = (await call(rbManager, "public.create_amc_visit_job($1)", [visit])).rows[0]!.r;
      expect((await as(rb.owner, "select complaint, status from service_requests where id = $1", [jobId])).rows[0]).toEqual({ complaint: "AMC maintenance visit 1 of 1", status: "requested" });
      await expect(call(rbManager, "public.create_amc_visit_job($1)", [visit])).rejects.toThrow(/already has a job/);
      await expect(call(rbManager, "public.mark_amc_paid($1, 600000, 'cash')", [id])).rejects.toThrow(/not more than/);
      await call(rbManager, "public.mark_amc_paid($1, 500000, 'upi', '2027-02-02')", [id]);
      await expect(call(rbManager, "public.mark_amc_paid($1, 500000, 'upi')", [id])).rejects.toThrow(/already marked as paid/);
      await expect(call(rbManager, "public.cancel_amc($1,'Customer left')", [id])).rejects.toThrow(/Only the owner/);
      await call(rb.owner, "public.cancel_amc($1,'Customer left')", [id]);
      await expect(call(rb.owner, "public.cancel_amc($1,'Again please')", [id])).rejects.toThrow(/already cancelled/);
    });
  });

  describe("reminders", () => {
    it("lists an unpaid invoice from the third day, drops it once paid, and tolerates dismissing twice", async () => {
      const jobId = await completedJob(rb, cust);
      const id = (await call(rb.owner, "public.create_invoice_from_job($1)", [jobId])).rows[0]!.r;
      await as(rb.owner, "insert into invoice_lines (business_id, invoice_id, description, quantity, unit_price_paise, gst_rate_percent) values ($1,$2,'Service',1,100000,0)", [rb.id, id]);
      await call(rb.owner, "public.issue_invoice($1)", [id]);
      const issued = (await as<{ d: string }>(rb.owner, "select issued_on::text d from invoices where id = $1", [id])).rows[0]!.d;
      const day = (n: number) => new Date(Date.parse(issued) + n * 86_400_000).toISOString().slice(0, 10);
      expect(await kinds(day(2))).not.toContain("invoice_overdue");
      const reminder = (await due(day(3))).rows.find((r) => r.kind === "invoice_overdue")!;
      expect(reminder).toMatchObject({ subject_id: id, due_on: day(3), amount_paise: "100000" });
      expect(reminder.period_key).toBe("overdue");
      // Part payment lowers the balance but does not clear the reminder.
      await call(rb.owner, "public.record_payment($1, 40000, 'cash')", [id]);
      expect((await due(day(10))).rows.find((r) => r.kind === "invoice_overdue")!.amount_paise).toBe("60000");
      await expect(call(rbTechnician, "public.dismiss_reminder($1,'invoice_overdue',$2,'overdue')", [rb.id, id])).rejects.toThrow(/cannot do that/);
      // Dismissing checks the real current date, and this invoice only becomes overdue three days from now.
      await expect(call(rb.owner, "public.dismiss_reminder($1,'invoice_overdue',$2,'overdue')", [rb.id, id])).rejects.toThrow(/no longer due/);
    });

    it("shows warranty expiry from 30 days ahead until the last covered day, once", async () => {
      const product = await addProduct("2026-03-15", 12);
      const ends = "2027-03-14";
      const rows = async (today: string) => (await due(today)).rows.filter((x) => x.subject_id === product);
      expect(await rows("2027-02-11")).toHaveLength(0);
      const first = await rows("2027-02-12");
      expect(first).toHaveLength(1);
      expect(first[0]).toMatchObject({ kind: "warranty_expiring", due_on: ends, period_key: ends });
      expect(await rows(ends)).toHaveLength(1);
      expect(await rows("2027-03-15")).toHaveLength(0);
    });

    it("lets a manager dismiss a due reminder, once, and it stays dismissed", async () => {
      const today = (await db.query<{ d: string }>("select (now() at time zone 'Asia/Kolkata')::date::text as d")).rows[0]!.d;
      const product = (await as<{ id: string }>(rb.owner, "insert into products (business_id, customer_id, brand, model, purchase_date, warranty_months) values ($1,$2,'Daikin','FTL',($3::date - interval '12 months' + interval '10 days')::date,12) returning id", [rb.id, cust, today])).rows[0]!.id;
      const open = async (user = rb.owner) => (await as<{ period_key: string }>(user, "select period_key from public.due_reminders($1) where subject_id = $2", [rb.id, product])).rows;
      const [reminder] = await open();
      expect(reminder).toBeDefined();
      await expect(call(rbTechnician, "public.dismiss_reminder($1,'warranty_expiring',$2,$3)", [rb.id, product, reminder!.period_key])).rejects.toThrow(/cannot do that/);
      await expect(call(b.owner, "public.dismiss_reminder($1,'warranty_expiring',$2,$3)", [rb.id, product, reminder!.period_key])).rejects.toThrow(/cannot do that/);
      await expect(call(rbManager, "public.dismiss_reminder($1,'warranty_expiring',$2,'1999-01-01')", [rb.id, product])).rejects.toThrow(/no longer due/);
      await call(rbManager, "public.dismiss_reminder($1,'warranty_expiring',$2,$3)", [rb.id, product, reminder!.period_key]);
      expect(await open()).toHaveLength(0);
      await expect(call(rbManager, "public.dismiss_reminder($1,'warranty_expiring',$2,$3)", [rb.id, product, reminder!.period_key])).rejects.toThrow(/no longer due/);
      expect((await db.query("select count(*)::int c from reminder_acks where subject_id = $1", [product])).rows[0].c).toBe(1);
    });

    it("ignores unknown or incomplete warranties", async () => {
      const unknown = await addProduct(null, null);
      const noMonths = await addProduct("2026-03-15", null);
      const zero = await addProduct("2026-03-15", 0);
      const ids = (await due("2027-03-01")).rows.map((r) => r.subject_id);
      for (const id of [unknown, noMonths, zero]) expect(ids).not.toContain(id);
    });

    it("warns about AMC expiry and visits, and stops warning once the contract is renewed", async () => {
      const product = await addProduct("2025-01-01", 12);
      const first = (await call(rb.owner, "public.create_amc_contract($1,'2028-01-01',12,1,200000)", [product])).rows[0]!.r;
      expect((await due("2028-06-01")).rows.filter((r) => r.subject_id === first)).toHaveLength(0);
      const visit = (await as<{ id: string; d: string }>(rb.owner, "select id, due_on::text d from amc_visits where contract_id = $1", [first])).rows[0]!;
      expect(visit.d).toBe("2028-07-02");
      expect((await due("2028-06-02")).rows.filter((r) => r.subject_id === visit.id)).toHaveLength(1);
      expect((await due("2028-06-01")).rows.filter((r) => r.subject_id === visit.id)).toHaveLength(0);
      await call(rb.owner, "public.create_amc_visit_job($1)", [visit.id]);
      expect((await due("2028-07-02")).rows.filter((r) => r.subject_id === visit.id)).toHaveLength(0);
      expect((await due("2028-12-01")).rows.filter((r) => r.kind === "amc_expiring" && r.subject_id === first)).toHaveLength(1);
      expect((await due("2028-11-30")).rows.filter((r) => r.kind === "amc_expiring" && r.subject_id === first)).toHaveLength(0);
      await call(rb.owner, "public.create_amc_contract($1,'2029-01-01',12,1,200000)", [product]);
      expect((await due("2028-12-01")).rows.filter((r) => r.kind === "amc_expiring" && r.subject_id === first)).toHaveLength(0);
    });

    it("keeps each business and each role to what it may see", async () => {
      expect((await as(rbTechnician, "select * from public.due_reminders($1, '2027-03-01')", [rb.id])).rowCount).toBe(0);
      expect((await as(b.owner, "select * from public.due_reminders($1, '2027-03-01')", [rb.id])).rowCount).toBe(0);
      expect((await as(null, "select 1 as x")).rowCount).toBe(1);
      await expect(as(null, "select * from public.due_reminders($1)", [rb.id])).rejects.toThrow(/permission denied/);
    });
  });
});

describe("messaging", () => {
  let mb: Awaited<ReturnType<typeof newBusiness>>;
  let manager: string;
  let tech: string;
  let phoneSeq = 0;
  const call = (user: string, sql: string, params: unknown[] = []) => as(user, `select * from ${sql}`, params);
  const service = (sql: string, params: unknown[] = []) => db.query(`select * from ${sql}`, params);
  const newCustomer = async (consents: [string, boolean][] = []) => {
    const phone = `+9198100${String(10000 + ++phoneSeq)}`;
    const id = (await as<{ id: string }>(mb.owner, "insert into customers (business_id, name, phone) values ($1,'Msg customer',$2) returning id", [mb.id, phone])).rows[0]!.id;
    for (const [channel, granted] of consents) {
      await as(mb.owner, "insert into consent_events (business_id, customer_id, channel, purpose, granted, source) values ($1,$2,$3,'service',$4,'test')", [mb.id, id, channel, granted]);
    }
    return { id, phone };
  };
  const queue = (user: string, customer: string, key: string | null = null, channel = "auto") =>
    call(user, "public.queue_message($1,'appointment_scheduled','Hello, your visit is booked.',$2,'job',null,$3)", [customer, channel, key]).then((r) => r.rows[0] as { id: string; channel: string; status: string; skip_reason: string | null; duplicate: boolean });
  const statusOf = async (id: string) => (await db.query("select status from message_log where id = $1", [id])).rows[0].status as string;

  beforeAll(async () => {
    mb = await newBusiness("Messaging Repairs");
    manager = await addMember(mb, "manager");
    tech = await addMember(mb, "technician");
    await call(mb.owner, "public.save_messaging_settings($1,'109876543210')", [mb.id]);
  });

  describe("sending rules", () => {
    it("chooses the channel from consent and records why a message was skipped", async () => {
      const none = await newCustomer();
      expect(await queue(mb.owner, none.id)).toMatchObject({ status: "skipped", skip_reason: "no_consent", channel: "whatsapp" });
      const wa = await newCustomer([["whatsapp", true]]);
      expect(await queue(mb.owner, wa.id)).toMatchObject({ status: "queued", channel: "whatsapp", skip_reason: null });
      const sms = await newCustomer([["sms", true]]);
      expect(await queue(mb.owner, sms.id)).toMatchObject({ status: "queued", channel: "sms" });
      const both = await newCustomer([["whatsapp", true], ["sms", true]]);
      expect((await queue(mb.owner, both.id)).channel).toBe("whatsapp");
      expect(await queue(mb.owner, sms.id, null, "whatsapp")).toMatchObject({ status: "skipped", skip_reason: "no_consent" });
    });

    it("treats the latest consent record as the truth", async () => {
      const c = await newCustomer([["whatsapp", true], ["whatsapp", false]]);
      expect(await queue(mb.owner, c.id)).toMatchObject({ status: "skipped", skip_reason: "opted_out" });
      await as(mb.owner, "insert into consent_events (business_id, customer_id, channel, purpose, granted, source) values ($1,$2,'whatsapp','service',true,'asked again')", [mb.id, c.id]);
      expect((await queue(mb.owner, c.id)).status).toBe("queued");
    });

    it("never sends the same keyed message twice", async () => {
      const c = await newCustomer([["whatsapp", true]]);
      const first = await queue(mb.owner, c.id, "appointment:x");
      const again = await queue(manager, c.id, "appointment:x");
      expect(again).toMatchObject({ id: first.id, duplicate: true });
      expect((await db.query("select count(*)::int n from message_log where dedupe_key = 'appointment:x'")).rows[0].n).toBe(1);
    });

    it("lets only owners and managers send, and only to their own customers", async () => {
      const c = await newCustomer([["whatsapp", true]]);
      await expect(queue(tech, c.id)).rejects.toThrow(/Customer not found/);
      await expect(queue(b.owner, c.id)).rejects.toThrow(/Customer not found/);
      expect((await queue(manager, c.id)).status).toBe("queued");
    });
  });

  describe("delivery states", () => {
    it("only move forward, and repeats change nothing", async () => {
      const c = await newCustomer([["whatsapp", true]]);
      const m = await queue(mb.owner, c.id);
      expect((await call(mb.owner, "public.mark_message($1,'sent','wamid.A1')", [m.id])).rows[0]!.mark_message).toBe(true);
      expect((await service("public.record_message_status('whatsapp_cloud','wamid.A1','delivered')")).rows[0]!.record_message_status).toBe(false); // the message was sent by the simulator
      await db.query("update message_log set provider = 'whatsapp_cloud' where id = $1", [m.id]);
      expect((await service("public.record_message_status('whatsapp_cloud','wamid.A1','delivered')")).rows[0]!.record_message_status).toBe(true);
      expect((await service("public.record_message_status('whatsapp_cloud','wamid.A1','delivered')")).rows[0]!.record_message_status).toBe(false);
      expect((await service("public.record_message_status('whatsapp_cloud','wamid.A1','sent')")).rows[0]!.record_message_status).toBe(false);
      expect((await service("public.record_message_status('whatsapp_cloud','wamid.A1','failed','late')")).rows[0]!.record_message_status).toBe(false);
      expect(await statusOf(m.id)).toBe("delivered");
      await service("public.record_message_status('whatsapp_cloud','wamid.A1','read')");
      expect(await statusOf(m.id)).toBe("read");
      expect((await service("public.record_message_status('whatsapp_cloud','unknown-id','read')")).rows[0]!.record_message_status).toBe(false);
    });

    it("records a failure with its reason, and staff updates need staff access", async () => {
      const c = await newCustomer([["whatsapp", true]]);
      const m = await queue(mb.owner, c.id);
      await expect(call(tech, "public.mark_message($1,'sent')", [m.id])).rejects.toThrow(/Message not found/);
      await call(mb.owner, "public.mark_message($1,'failed',null,'Not a WhatsApp number')", [m.id]);
      expect((await db.query("select status, error from message_log where id = $1", [m.id])).rows[0]).toEqual({ status: "failed", error: "Not a WhatsApp number" });
    });

    it("falls back to SMS once, only when SMS is allowed", async () => {
      const both = await newCustomer([["whatsapp", true], ["sms", true]]);
      const m = await queue(mb.owner, both.id);
      expect((await call(mb.owner, "public.queue_sms_fallback($1)", [m.id])).rowCount).toBe(0); // not failed yet
      await call(mb.owner, "public.mark_message($1,'failed',null,'x')", [m.id]);
      const fb = await call(mb.owner, "public.queue_sms_fallback($1)", [m.id]);
      expect(fb.rows[0]).toMatchObject({ channel: "sms", status: "queued", to_phone: both.phone });
      expect((await call(mb.owner, "public.queue_sms_fallback($1)", [m.id])).rowCount).toBe(0);
      const waOnly = await newCustomer([["whatsapp", true]]);
      const m2 = await queue(mb.owner, waOnly.id);
      await call(mb.owner, "public.mark_message($1,'failed',null,'x')", [m2.id]);
      expect((await call(mb.owner, "public.queue_sms_fallback($1)", [m2.id])).rowCount).toBe(0);
    });
  });

  describe("inbound messages", () => {
    const ingest = (phone: string, body: string, pid: string, number = "109876543210") =>
      service("public.ingest_whatsapp_message($1,$2,$3,$4,now())", [number, pid, phone, body]).then((r) => r.rows[0] as { business_id: string; inbound_id: string; customer_id: string | null; kind: string; duplicate: boolean; action: string | null } | undefined);
    const consentRows = async (customer: string) => (await db.query("select count(*)::int n from consent_events where customer_id = $1", [customer])).rows[0].n as number;

    it("ignores a phone number ID that belongs to no business", async () => {
      expect(await ingest("+919810099999", "hello", "w1", "555555555")).toBeUndefined();
    });

    it("STOP withdraws every channel, once, and later messages are skipped", async () => {
      const c = await newCustomer([["whatsapp", true], ["sms", true]]);
      const r = await ingest(c.phone, "  Stop ", "stop-1");
      expect(r).toMatchObject({ business_id: mb.id, customer_id: c.id, kind: "opt_out", duplicate: false, action: "opt_out_ack" });
      const after = await consentRows(c.id);
      expect(await queue(mb.owner, c.id)).toMatchObject({ status: "skipped", skip_reason: "opted_out" });
      expect(await ingest(c.phone, "STOP", "stop-1")).toMatchObject({ duplicate: true, action: null });
      expect(await consentRows(c.id)).toBe(after);
      await ingest(c.phone, "unsubscribe", "stop-2");
      expect(await consentRows(c.id)).toBe(after); // already withdrawn everywhere
    });

    it("SUBSCRIBE grants WhatsApp service messages only", async () => {
      const c = await newCustomer();
      expect(await ingest(c.phone, "SUBSCRIBE", "sub-1")).toMatchObject({ kind: "opt_in", action: "opt_in_ack" });
      expect(await queue(mb.owner, c.id)).toMatchObject({ status: "queued", channel: "whatsapp" });
      const marketing = (await db.query("select count(*)::int n from consent_events where customer_id = $1 and purpose = 'marketing'", [c.id])).rows[0].n;
      expect(marketing).toBe(0);
      expect((await db.query("select source from consent_events where customer_id = $1 order by id desc limit 1", [c.id])).rows[0].source).toBe("WhatsApp reply: SUBSCRIBE");
    });

    it("does not guess for an unknown number, and treats other text as a plain message", async () => {
      expect(await ingest("+919810088888", "STOP", "unk-1")).toMatchObject({ customer_id: null, action: "unknown_number" });
      const c = await newCustomer();
      expect(await ingest(c.phone, "My AC is not cooling", "txt-1")).toMatchObject({ kind: "message", action: null, customer_id: c.id });
      expect(await consentRows(c.id)).toBe(0);
    });

    it("keeps a simulated message from changing anyone's consent", async () => {
      const c = await newCustomer([["whatsapp", true]]);
      const r = await call(manager, "public.simulate_inbound($1,$2,'STOP')", [mb.id, c.phone]);
      expect(r.rows[0]).toMatchObject({ kind: "opt_out", customer_id: c.id });
      expect((await queue(mb.owner, c.id)).status).toBe("queued");
      expect((await db.query("select simulated from inbound_messages where id = $1", [r.rows[0]!.inbound_id])).rows[0].simulated).toBe(true);
      await expect(call(tech, "public.simulate_inbound($1,$2,'hi')", [mb.id, c.phone])).rejects.toThrow(/cannot do that/);
      await expect(call(b.owner, "public.simulate_inbound($1,$2,'hi')", [mb.id, c.phone])).rejects.toThrow(/cannot do that/);
      await expect(call(mb.owner, "public.simulate_inbound($1,'12345','hi')", [mb.id])).rejects.toThrow(/10-digit/);
    });

    it("marks a message handled once", async () => {
      const c = await newCustomer();
      const r = (await ingest(c.phone, "Please call me", "h-1"))!;
      await expect(call(tech, "public.mark_inbound_handled($1)", [r.inbound_id])).rejects.toThrow(/Message not found/);
      await call(manager, "public.mark_inbound_handled($1)", [r.inbound_id]);
      const first = (await db.query("select handled_at from inbound_messages where id = $1", [r.inbound_id])).rows[0].handled_at;
      await call(manager, "public.mark_inbound_handled($1)", [r.inbound_id]);
      expect((await db.query("select handled_at from inbound_messages where id = $1", [r.inbound_id])).rows[0].handled_at).toEqual(first);
    });

    it("records one automatic reply per inbound message", async () => {
      const c = await newCustomer();
      const r = (await ingest(c.phone, "SUBSCRIBE", "rep-1"))!;
      const args = [mb.id, c.id, c.phone, "reply_opt_in_ack", "You are subscribed.", r.inbound_id];
      const id = (await service("public.record_auto_reply($1,$2,$3,$4,$5,$6)", args)).rows[0]!.record_auto_reply as string | null;
      expect(id).toBeTruthy();
      expect((await service("public.record_auto_reply($1,$2,$3,$4,$5,$6)", args)).rows[0]!.record_auto_reply).toBeNull();
      expect((await service("public.finish_auto_reply($1,'sent','wamid.R1')", [id])).rows[0]!.finish_auto_reply).toBe(true);
    });
  });

  describe("access", () => {
    it("settings: only the owner links a number, and a number links to one business", async () => {
      await expect(call(manager, "public.save_messaging_settings($1,'111111111')", [mb.id])).rejects.toThrow(/Only the owner/);
      await expect(call(mb.owner, "public.save_messaging_settings($1,'12ab')", [mb.id])).rejects.toThrow(/5 to 20 digits/);
      await expect(call(b.owner, "public.save_messaging_settings($1,'109876543210')", [b.id])).rejects.toThrow(/already linked/);
      await call(b.owner, "public.save_messaging_settings($1,'222222222')", [b.id]);
      await call(b.owner, "public.save_messaging_settings($1,'')", [b.id]);
      expect((await db.query("select whatsapp_phone_number_id p from messaging_settings where business_id = $1", [b.id])).rows[0].p).toBeNull();
    });

    it("hides messages from technicians and other businesses, and keeps webhook functions private", async () => {
      expect(await count(tech, "message_log", mb.id)).toBe(0);
      expect(await count(tech, "inbound_messages", mb.id)).toBe(0);
      expect(await count(b.owner, "message_log", mb.id)).toBe(0);
      expect(await count(b.owner, "inbound_messages", mb.id)).toBe(0);
      expect(await count(mb.owner, "message_log", mb.id)).toBeGreaterThan(0);
      await expect(call(mb.owner, "public.ingest_whatsapp_message('109876543210','x','+919810011111','STOP',now())")).rejects.toThrow(/permission denied/);
      await expect(call(mb.owner, "public.record_message_status('simulator','x','read')")).rejects.toThrow(/permission denied/);
      await expect(as(mb.owner, "insert into message_log (business_id, channel, template_code, body, to_phone, status) values ($1,'sms','abc','x','+919810011111','sent')", [mb.id])).rejects.toThrow();
    });
  });
});

describe("data rights", () => {
  let biz: Awaited<ReturnType<typeof newBusiness>>;
  let mgr: string;
  let tech: string;
  const call = (user: string, sql: string, params: unknown[] = []) => as(user, `select * from ${sql}`, params);

  beforeAll(async () => {
    biz = await newBusiness("Data Rights Repairs");
    mgr = await addMember(biz, "manager");
    tech = await addMember(biz, "technician");
  });

  const person = async (name: string, phone: string) => {
    const id = (await as<{ id: string }>(biz.owner, "insert into customers (business_id, name, phone, email, address, pincode) values ($1,$2,$3,'p@example.com','12 Lane',$4) returning id", [biz.id, name, phone, "560001"])).rows[0]!.id;
    await as(biz.owner, "insert into consent_events (business_id, customer_id, channel, purpose, granted, source) values ($1,$2,'whatsapp','service',true,'told me at the counter')", [biz.id, id]);
    await db.query("insert into message_log (business_id, customer_id, channel, template_code, body, to_phone, status, skip_reason) values ($1,$2,'whatsapp','job_completed','Hello Rina, done',$3,'skipped','no_consent')", [biz.id, id, phone]);
    await db.query("insert into inbound_messages (business_id, customer_id, from_phone, body, provider, provider_message_id, kind, received_at) values ($1,$2,$3,'please call me','whatsapp_cloud',$4,'message',now())", [biz.id, id, phone, `m-${id}`]);
    return id;
  };

  it("exports a customer's data for owners and managers only, and logs it", async () => {
    const id = await person("Rina Export", "+919820000001");
    const data = (await call(mgr, "public.export_customer($1)", [id])).rows[0]!.export_customer;
    expect(data.customer).toMatchObject({ name: "Rina Export", email: "p@example.com" });
    expect(data.consent_history).toHaveLength(1);
    expect(data.messages_sent[0].text).toBe("Hello Rina, done");
    expect(data.messages_received[0].text).toBe("please call me");
    await expect(call(tech, "public.export_customer($1)", [id])).rejects.toThrow(/cannot do that/);
    const other = await newBusiness("Someone Else");
    await expect(call(other.owner, "public.export_customer($1)", [id])).rejects.toThrow(/cannot do that/);
    expect((await db.query("select 1 from audit_logs where business_id = $1 and action = 'EXPORT' and entity_id = $2", [biz.id, id])).rowCount).toBe(1);
  });

  it("summarises money owed over all invoices, for owners and managers only", async () => {
    await db.query("update businesses set gstin = '27AAPFU0939F1ZV', address = '1 Main Road, Pune' where id = $1", [biz.id]);
    const cust = await person("Rina Summary", "+919820000004");
    const summary = async (user: string = biz.owner) => (await call(user, "public.business_summary($1, (now() at time zone 'Asia/Kolkata')::date)", [biz.id])).rows[0]!.business_summary;
    const before = await summary();
    const job = await completedJob(biz as typeof a, cust);
    const invoice = (await as<{ r: string }>(biz.owner, "select public.create_invoice_from_job($1) as r", [job])).rows[0]!.r;
    await as(biz.owner, "insert into invoice_lines (business_id, invoice_id, description, quantity, unit_price_paise, gst_rate_percent) values ($1,$2,'Service',1,100000,18)", [biz.id, invoice]);
    await as(biz.owner, "select public.issue_invoice($1)", [invoice]);
    await as(biz.owner, "select public.record_payment($1,50000,'upi','UTR1')", [invoice]);
    const after = await summary(mgr);
    expect(after.to_collect_paise - before.to_collect_paise).toBe(118000 - 50000);
    expect(after.unpaid_invoices - before.unpaid_invoices).toBe(1);
    expect(after.received_this_month_paise - before.received_this_month_paise).toBe(50000);
    await expect(summary(tech)).rejects.toThrow(/cannot do that/);
    const other = await newBusiness("Nosy Neighbour");
    await expect(call(other.owner, "public.business_summary($1, current_date)", [biz.id])).rejects.toThrow(/cannot do that/);
  });

  it("erases personal details but keeps invoices and the message trail", async () => {
    const id = await person("Rina Erase", "+919820000002");
    const bystander = await person("Rina Bystander", "+919820000003");
    const open = await addJob(biz.owner, biz.id, id);
    await expect(call(biz.owner, "public.erase_customer($1,'Rina Erase')", [id])).rejects.toThrow(/open jobs/);
    await as(biz.owner, "select public.cancel_job($1,'test')", [open.id]).catch(() => as(biz.owner, "update service_requests set status = 'cancelled' where id = $1", [open.id]));
    const job = await completedJob(biz as typeof a, id);
    await call(biz.owner, "public.create_invoice_from_job($1)", [job]);

    await expect(call(mgr, "public.erase_customer($1,'Rina Erase')", [id])).rejects.toThrow(/Only the owner/);
    await expect(call(biz.owner, "public.erase_customer($1,'wrong name')", [id])).rejects.toThrow(/exactly/);
    await call(biz.owner, "public.erase_customer($1,' rina erase ')", [id]);

    const c = (await db.query("select * from customers where id = $1", [id])).rows[0];
    expect(c).toMatchObject({ name: "Erased customer", phone: "erased", email: null, address: null, pincode: null });
    expect(c.erased_at).not.toBeNull();
    const consent = await db.query("select distinct on (channel, purpose) channel, granted from consent_events where customer_id = $1 order by channel, purpose, id desc", [id]);
    expect(consent.rows.every((r) => r.granted === false)).toBe(true);
    expect((await db.query("select 1 from consent_events where customer_id = $1 and source <> 'erased'", [id])).rowCount).toBe(0);
    expect((await db.query("select body, to_phone from message_log where customer_id = $1", [id])).rows).toEqual([{ body: "[erased]", to_phone: "erased" }]);
    expect((await db.query("select body, from_phone from inbound_messages where customer_id = $1", [id])).rows).toEqual([{ body: "[erased]", from_phone: "[erased]" }]);
    expect((await db.query("select 1 from invoices where job_id = $1", [job])).rowCount).toBe(1);
    expect((await db.query("select 1 from audit_logs where action = 'ERASE' and entity_id = $1", [id])).rowCount).toBe(1);
    expect((await db.query("select name from customers where id = $1", [bystander])).rows[0].name).toBe("Rina Bystander");
    await expect(call(biz.owner, "public.erase_customer($1,'Erased customer')", [id])).rejects.toThrow(/already been erased/);
  });
});
