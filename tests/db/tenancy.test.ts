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

async function newUser() {
  const id = randomUUID();
  await db.query("insert into auth.users (id) values ($1)", [id]);
  return id;
}

async function newBusiness(name: string) {
  const owner = await newUser();
  const { rows } = await as<{ id: string }>(owner, "select public.create_business($1, 'Owner', 'Main') as id", [name]);
  return { owner, id: rows[0]!.id };
}

async function addMember(business: { id: string; owner: string }, role: string) {
  const user = await newUser();
  await as(business.owner, "insert into memberships (business_id, user_id, role, display_name) values ($1,$2,$3::member_role,$4)", [business.id, user, role, role]);
  return user;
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
    await expect(as(b.owner, "insert into memberships (business_id, user_id, role, display_name) values ($1,$2,'owner','x')", [a.id, b.owner])).rejects.toThrow(/row-level security/);
  });

  it("rejects references to another business's records", async () => {
    await expect(addJob(a.owner, a.id, customerB)).rejects.toThrow(/foreign key/);
    await expect(addJob(a.owner, a.id, customerA, b.owner)).rejects.toThrow(/foreign key/);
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
    await expect(addMember({ id: a.id, owner: manager }, "viewer")).rejects.toThrow(/row-level security/);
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

  it("always keeps one owner", async () => {
    await expect(as(a.owner, "update memberships set role = 'viewer' where user_id = $1", [a.owner])).rejects.toThrow(/at least one active owner/);
    await expect(as(a.owner, "delete from memberships where user_id = $1", [a.owner])).rejects.toThrow(/at least one active owner/);
  });

  it("allows one business per account at onboarding", async () => {
    await expect(as(a.owner, "select public.create_business('Second','Owner','Main')")).rejects.toThrow(/already belongs/);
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
    const move = (status: string) => as(a.owner, "update service_requests set status = $1 where id = $2", [status, job.id]);
    await expect(move("completed")).rejects.toThrow(/Invalid job status/);
    for (const s of ["scheduled", "en_route", "arrived", "in_progress", "completed"]) await move(s);
    await expect(move("cancelled")).rejects.toThrow(/Invalid job status/);
  });

  it("rejects a duplicate serial for the same brand", async () => {
    const add = () => as(a.owner, "insert into products (business_id, customer_id, brand, model, serial_number) values ($1,$2,'Voltas','183V','SN1')", [a.id, customerA]);
    await add();
    await expect(add()).rejects.toThrow(/duplicate key/);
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
