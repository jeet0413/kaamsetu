/** Reads are scoped by row level security; the business filter covers users in several businesses. */
import type { JobStatus, Role } from "@/lib/i18n/en-IN";
import { createClient } from "@/lib/supabase/server";
import type { Context } from "./context";
import * as demo from "./demo-data";
import { customerSearch, isUuid } from "@/features/customers/search";
import { CLOSED_STATUSES, OPEN_STATUSES } from "@/features/jobs/status";

export type Customer = { id: string; name: string; phone: string };
export type Job = { id: string; reference: string; customer: string; complaint: string; status: JobStatus; scheduledAt: string | null; assignee: string | null };
export type JobDetail = Job & { customerId: string; customerPhone: string; productId: string | null; assignedTo: string | null; preferredAt: string | null; createdAt: string };
export type JobEvent = { status: JobStatus; note: string | null; createdAt: string };
export type Product = { id: string; name: string; customer: string; serial: string | null; purchaseDate: string | null; warrantyMonths: number | null; extendedMonths: number; proofOnFile: boolean };
export type ProductDetail = Product & {
  customerId: string; brand: string; model: string; invoiceNumber: string | null;
  warrantyType: string; soldByBusiness: boolean; notes: string | null;
};
export type Branch = { id: string; name: string; city: string | null; pincode: string | null };
export type Member = { id: string; name: string; role: Role; active: boolean };
export type CustomerDetail = Customer & { email: string | null; address: string | null; pincode: string | null };
export type ConsentEvent = { channel: string; purpose: string; granted: boolean; source: string; createdAt: string };
export type Invitation = { id: string; name: string; email: string; role: Role; expiresAt: string };

export const PAGE_SIZE = 50;

function unwrap<T>(result: { data: T | null; error: unknown }): T {
  if (result.error || result.data === null) throw new Error("Could not load data");
  return result.data;
}

export async function listCustomers(ctx: Context, query = "", page = 1): Promise<{ rows: Customer[]; hasMore: boolean }> {
  const search = customerSearch(query);
  if (ctx.demo) {
    const rows = demo.demoCustomers.filter((c) =>
      search?.column === "phone" ? c.phone.replace(/\D/g, "").includes(search.text) : c.name.toLowerCase().includes((search?.text ?? "").toLowerCase()));
    return { rows, hasMore: false };
  }
  const db = await createClient();
  let request = db.from("customers").select("id, name, phone").eq("business_id", ctx.businessId);
  if (search) request = request.ilike(search.column, search.pattern);
  const from = (page - 1) * PAGE_SIZE;
  // One extra row tells us whether there is a next page.
  const rows = unwrap(await request.order("name").order("id").range(from, from + PAGE_SIZE));
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
}

export async function getCustomer(ctx: Context, id: string): Promise<CustomerDetail | null> {
  if (ctx.demo) {
    const found = demo.demoCustomers.find((c) => c.id === id);
    return found ? { ...found, email: null, address: null, pincode: null } : null;
  }
  if (!isUuid(id)) return null;
  const db = await createClient();
  const { data, error } = await db.from("customers").select("id, name, phone, email, address, pincode").eq("business_id", ctx.businessId).eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load data");
  return data;
}

export async function listConsent(ctx: Context, customerId: string): Promise<ConsentEvent[]> {
  if (ctx.demo) return [];
  const db = await createClient();
  const rows = unwrap(await db.from("consent_events").select("channel, purpose, granted, source, created_at").eq("business_id", ctx.businessId).eq("customer_id", customerId).order("id", { ascending: false }).limit(100));
  return rows.map((r) => ({ channel: r.channel, purpose: r.purpose, granted: r.granted, source: r.source, createdAt: r.created_at }));
}

export async function listInvitations(ctx: Context): Promise<Invitation[]> {
  if (ctx.demo) return [];
  const db = await createClient();
  const rows = unwrap(await db.from("invitations").select("id, display_name, email, role, expires_at").eq("business_id", ctx.businessId).is("accepted_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }));
  return rows.map((r) => ({ id: r.id, name: r.display_name, email: r.email, role: r.role as Role, expiresAt: r.expires_at }));
}

const jobColumns = "id, reference, complaint, status, scheduled_at, assigned_to, customers(name), memberships(display_name)";

type JobRow = { id: string; reference: string; complaint: string; status: string; scheduled_at: string | null; customers: unknown; memberships: unknown };

const toJob = (r: JobRow): Job => ({
  id: r.id, reference: r.reference, complaint: r.complaint, status: r.status as JobStatus, scheduledAt: r.scheduled_at,
  customer: (r.customers as { name: string } | null)?.name ?? "",
  assignee: (r.memberships as { display_name: string } | null)?.display_name ?? null,
});

export async function listJobs(ctx: Context, customerId?: string, view: "open" | "closed" | "all" = "all"): Promise<Job[]> {
  if (ctx.demo) {
    const name = demo.demoCustomers.find((c) => c.id === customerId)?.name;
    const closed = ["completed", "invoiced", "paid", "cancelled"];
    return demo.demoJobs().filter((j) => (!customerId || j.customer === name) && (view === "all" || closed.includes(j.status) === (view === "closed")));
  }
  const db = await createClient();
  let request = db.from("service_requests").select(jobColumns).eq("business_id", ctx.businessId);
  if (customerId) request = request.eq("customer_id", customerId);
  if (view !== "all") request = request.in("status", view === "open" ? OPEN_STATUSES : CLOSED_STATUSES);
  request = view === "open"
    ? request.order("scheduled_at", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false })
    : request.order("created_at", { ascending: false });
  return unwrap(await request.limit(PAGE_SIZE)).map((r) => toJob(r as JobRow));
}

export async function getJob(ctx: Context, id: string): Promise<JobDetail | null> {
  if (ctx.demo) {
    const j = demo.demoJobs().find((x) => x.id === id);
    if (!j) return null;
    const c = demo.demoCustomers.find((x) => x.name === j.customer);
    return { ...j, customerId: c?.id ?? "c1", customerPhone: c?.phone ?? "", productId: null, assignedTo: null, preferredAt: null, createdAt: new Date().toISOString() };
  }
  if (!isUuid(id)) return null;
  const db = await createClient();
  const { data, error } = await db.from("service_requests")
    .select(`${jobColumns}, customer_id, product_id, preferred_at, created_at`.replace("customers(name)", "customers(name, phone)"))
    .eq("business_id", ctx.businessId).eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load data");
  if (!data) return null;
  const r = data as unknown as JobRow & { customer_id: string; product_id: string | null; assigned_to: string | null; preferred_at: string | null; created_at: string };
  return {
    ...toJob(r), customerId: r.customer_id, customerPhone: (r.customers as { phone: string } | null)?.phone ?? "",
    productId: r.product_id, assignedTo: r.assigned_to, preferredAt: r.preferred_at, createdAt: r.created_at,
  };
}

export async function listJobEvents(ctx: Context, jobId: string): Promise<JobEvent[]> {
  if (ctx.demo) return [{ status: "requested", note: null, createdAt: new Date().toISOString() }];
  const db = await createClient();
  const rows = unwrap(await db.from("job_events").select("status, note, created_at").eq("business_id", ctx.businessId).eq("job_id", jobId).order("id"));
  return rows.map((r) => ({ status: r.status as JobStatus, note: r.note, createdAt: r.created_at }));
}

export async function listProducts(ctx: Context, customerId?: string): Promise<Product[]> {
  if (ctx.demo) {
    const name = demo.demoCustomers.find((c) => c.id === customerId)?.name;
    return demo.demoProducts().filter((p) => !customerId || p.customer === name);
  }
  const db = await createClient();
  let request = db.from("products").select("id, brand, model, serial_number, purchase_date, warranty_months, extended_warranty_months, proof_on_file, customers(name)").eq("business_id", ctx.businessId);
  if (customerId) request = request.eq("customer_id", customerId);
  const rows = unwrap(await request.order("created_at", { ascending: false }).limit(PAGE_SIZE));
  return rows.map((r) => ({
    id: r.id, name: `${r.brand} ${r.model}`, serial: r.serial_number, purchaseDate: r.purchase_date,
    warrantyMonths: r.warranty_months, extendedMonths: r.extended_warranty_months, proofOnFile: r.proof_on_file,
    customer: (r.customers as unknown as { name: string } | null)?.name ?? "",
  }));
}

export async function dashboardCounts(ctx: Context) {
  if (ctx.demo) {
    const jobs = demo.demoJobs();
    return {
      openJobs: jobs.filter((j) => !["completed", "invoiced", "paid", "cancelled"].includes(j.status)).length,
      completedJobs: jobs.filter((j) => j.status === "completed").length,
      customers: demo.demoCustomers.length,
      products: demo.demoProducts().length,
    };
  }
  const db = await createClient();
  const count = (table: string) => db.from(table).select("id", { count: "exact", head: true }).eq("business_id", ctx.businessId);
  const results = await Promise.all([
    count("service_requests").in("status", ["requested", "scheduled", "en_route", "arrived", "in_progress"]),
    count("service_requests").eq("status", "completed"),
    count("customers"),
    count("products"),
  ]);
  if (results.some((r) => r.error)) throw new Error("Could not load data");
  const [openJobs, completedJobs, customers, products] = results.map((r) => r.count ?? 0) as [number, number, number, number];
  return { openJobs, completedJobs, customers, products };
}

export async function listBranches(ctx: Context): Promise<Branch[]> {
  if (ctx.demo) return demo.demoBranches;
  const db = await createClient();
  return unwrap(await db.from("branches").select("id, name, city, pincode").eq("business_id", ctx.businessId).order("created_at"));
}

export async function listTeam(ctx: Context): Promise<Member[]> {
  if (ctx.demo) return demo.demoTeam;
  const db = await createClient();
  const rows = unwrap(await db.from("memberships").select("user_id, display_name, role, active").eq("business_id", ctx.businessId).order("created_at"));
  return rows.map((r) => ({ id: r.user_id, name: r.display_name, role: r.role as Role, active: r.active }));
}

const productColumns = "id, customer_id, brand, model, serial_number, invoice_number, purchase_date, warranty_type, warranty_months, extended_warranty_months, sold_by_business, proof_on_file, warranty_notes, customers(name)";

type ProductRow = {
  id: string; customer_id: string; brand: string; model: string; serial_number: string | null; invoice_number: string | null;
  purchase_date: string | null; warranty_type: string; warranty_months: number | null; extended_warranty_months: number;
  sold_by_business: boolean; proof_on_file: boolean; warranty_notes: string | null; customers: unknown;
};

const toDetail = (r: ProductRow): ProductDetail => ({
  id: r.id, customerId: r.customer_id, brand: r.brand, model: r.model, name: `${r.brand} ${r.model}`,
  serial: r.serial_number, invoiceNumber: r.invoice_number, purchaseDate: r.purchase_date,
  warrantyType: r.warranty_type, warrantyMonths: r.warranty_months, extendedMonths: r.extended_warranty_months,
  soldByBusiness: r.sold_by_business, proofOnFile: r.proof_on_file, notes: r.warranty_notes,
  customer: (r.customers as { name: string } | null)?.name ?? "",
});

export async function getProduct(ctx: Context, id: string): Promise<ProductDetail | null> {
  if (ctx.demo) {
    const p = demo.demoProducts().find((x) => x.id === id);
    return p ? { ...p, customerId: "c1", brand: p.name, model: "", invoiceNumber: null, warrantyType: "manufacturer", soldByBusiness: true, notes: null } : null;
  }
  if (!isUuid(id)) return null;
  const db = await createClient();
  const { data, error } = await db.from("products").select(productColumns).eq("business_id", ctx.businessId).eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load data");
  return data ? toDetail(data as ProductRow) : null;
}

export async function customerOptions(ctx: Context): Promise<(readonly [string, string])[]> {
  if (ctx.demo) return demo.demoCustomers.map((c) => [c.id, c.name] as const);
  const db = await createClient();
  const rows = unwrap(await db.from("customers").select("id, name, phone").eq("business_id", ctx.businessId).order("name").limit(500));
  return rows.map((c) => [c.id, `${c.name} · ${c.phone}`] as const);
}
