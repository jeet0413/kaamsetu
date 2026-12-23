import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";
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
