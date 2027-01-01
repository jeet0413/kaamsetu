/** Reads are scoped by row level security; the business filter covers users in several businesses. */
import { todayInIndia } from "@/lib/format";
import type { JobStatus, Role } from "@/lib/i18n/en-IN";
import { createClient } from "@/lib/supabase/server";
import type { Context } from "./context";
import type { ClaimStatus } from "@/features/followups/validation";
import * as demo from "./demo-data";
import { currentConsent } from "@/features/customers/consent";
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

// Billing ------------------------------------------------------------------

export type Route = "authorised" | "independent";
export type EstimateLine = { id: string; route: Route; kind: string; description: string; quantity: number; unitPricePaise: number; gstRatePercent: number };
export type Estimate = { id: string; jobId: string; jobReference: string; status: string; chosenRoute: Route | null; decisionNote: string | null; decidedAt: string | null; lines: EstimateLine[] };
export type InvoiceLine = { id: string; description: string; quantity: number; unitPricePaise: number; gstRatePercent: number; taxablePaise: number; taxPaise: number };
export type Payment = { id: string; amountPaise: number; method: string; reference: string | null; createdAt: string; reversedAt: string | null; reversalReason: string | null };
export type Invoice = {
  id: string; jobId: string; jobReference: string; customerId: string; status: "draft" | "issued" | "void"; number: string | null; issuedOn: string | null;
  customerName: string; customerPhone: string; customerAddress: string | null;
  businessName: string; businessGstin: string | null; businessAddress: string | null; voidReason: string | null;
  lines: InvoiceLine[]; payments: Payment[]; paidPaise: number;
};
export type BusinessProfile = { name: string; gstin: string | null; phone: string | null; address: string | null; upiId: string | null };

const none = (r: { data: unknown; error: unknown }) => { if (r.error) throw new Error("Could not load data"); };

export async function getEstimate(ctx: Context, id: string): Promise<Estimate | null> {
  if (ctx.demo || !isUuid(id)) return null;
  const db = await createClient();
  const r = await db.from("estimates")
    .select("id, job_id, status, chosen_route, decision_note, decided_at, service_requests(reference), estimate_lines(id, route, kind, description, quantity, unit_price_paise, gst_rate_percent, created_at)")
    .eq("business_id", ctx.businessId).eq("id", id).order("created_at", { referencedTable: "estimate_lines" }).maybeSingle();
  none(r);
  if (!r.data) return null;
  const e = r.data as unknown as { id: string; job_id: string; status: string; chosen_route: Route | null; decision_note: string | null; decided_at: string | null; service_requests: { reference: string } | null; estimate_lines: { id: string; route: Route; kind: string; description: string; quantity: number; unit_price_paise: number; gst_rate_percent: number }[] };
  return {
    id: e.id, jobId: e.job_id, jobReference: e.service_requests?.reference ?? "", status: e.status, chosenRoute: e.chosen_route,
    decisionNote: e.decision_note, decidedAt: e.decided_at,
    lines: e.estimate_lines.map((l) => ({ id: l.id, route: l.route, kind: l.kind, description: l.description, quantity: l.quantity, unitPricePaise: l.unit_price_paise, gstRatePercent: l.gst_rate_percent })),
  };
}

export async function latestEstimateForJob(ctx: Context, jobId: string): Promise<{ id: string; status: string } | null> {
  if (ctx.demo) return null;
  const r = await (await createClient()).from("estimates").select("id, status").eq("business_id", ctx.businessId).eq("job_id", jobId).order("created_at", { ascending: false }).limit(1);
  none(r);
  return (r.data as { id: string; status: string }[])[0] ?? null;
}

export async function invoiceForJob(ctx: Context, jobId: string): Promise<{ id: string; status: string; number: string | null } | null> {
  if (ctx.demo) return null;
  const r = await (await createClient()).from("invoices").select("id, status, number").eq("business_id", ctx.businessId).eq("job_id", jobId).neq("status", "void").limit(1);
  none(r);
  return (r.data as { id: string; status: string; number: string | null }[])[0] ?? null;
}

const toPayment = (p: { id: string; amount_paise: number; method: string; reference: string | null; created_at: string; reversed_at: string | null; reversal_reason: string | null }): Payment => ({
  id: p.id, amountPaise: p.amount_paise, method: p.method, reference: p.reference, createdAt: p.created_at, reversedAt: p.reversed_at, reversalReason: p.reversal_reason,
});

export async function getInvoice(ctx: Context, id: string): Promise<Invoice | null> {
  if (ctx.demo || !isUuid(id)) return null;
  const r = await (await createClient()).from("invoices")
    .select("id, job_id, status, number, issued_on, customer_name, customer_phone, customer_address, business_name, business_gstin, business_address, void_reason, service_requests(reference, customer_id), invoice_lines(id, description, quantity, unit_price_paise, gst_rate_percent, taxable_paise, tax_paise, created_at), payments(id, amount_paise, method, reference, created_at, reversed_at, reversal_reason)")
    .eq("business_id", ctx.businessId).eq("id", id)
    .order("created_at", { referencedTable: "invoice_lines" }).order("created_at", { referencedTable: "payments" }).maybeSingle();
  none(r);
  if (!r.data) return null;
  const i = r.data as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const payments: Payment[] = (i.payments as never[]).map(toPayment);
  return {
    id: i.id, jobId: i.job_id, jobReference: i.service_requests?.reference ?? "", customerId: i.service_requests?.customer_id ?? "", status: i.status, number: i.number, issuedOn: i.issued_on,
    customerName: i.customer_name, customerPhone: i.customer_phone, customerAddress: i.customer_address,
    businessName: i.business_name, businessGstin: i.business_gstin, businessAddress: i.business_address, voidReason: i.void_reason,
    lines: i.invoice_lines.map((l: Record<string, number | string>) => ({ id: l.id, description: l.description, quantity: l.quantity, unitPricePaise: l.unit_price_paise, gstRatePercent: l.gst_rate_percent, taxablePaise: l.taxable_paise, taxPaise: l.tax_paise })),
    payments, paidPaise: payments.filter((p) => !p.reversedAt).reduce((n, p) => n + p.amountPaise, 0),
  };
}

export type InvoiceRow = { id: string; number: string | null; status: string; customer: string; totalPaise: number | null; paidPaise: number };

export async function listInvoices(ctx: Context): Promise<InvoiceRow[]> {
  if (ctx.demo) return [];
  const db = await createClient();
  const r = await db.from("invoices").select("id, number, status, customer_name, total_paise, created_at").eq("business_id", ctx.businessId).order("created_at", { ascending: false }).limit(PAGE_SIZE);
  none(r);
  const rows = r.data as { id: string; number: string | null; status: string; customer_name: string; total_paise: number | null }[];
  if (rows.length === 0) return [];
  const pays = await db.from("payments").select("invoice_id, amount_paise").eq("business_id", ctx.businessId).is("reversed_at", null).in("invoice_id", rows.map((x) => x.id));
  none(pays);
  const paid = new Map<string, number>();
  for (const p of pays.data as { invoice_id: string; amount_paise: number }[]) paid.set(p.invoice_id, (paid.get(p.invoice_id) ?? 0) + p.amount_paise);
  return rows.map((x) => ({ id: x.id, number: x.number, status: x.status, customer: x.customer_name, totalPaise: x.total_paise, paidPaise: paid.get(x.id) ?? 0 }));
}

export async function getBusinessProfile(ctx: Context): Promise<BusinessProfile> {
  if (ctx.demo) return { name: ctx.businessName, gstin: null, phone: null, address: null, upiId: null };
  const r = await (await createClient()).from("businesses").select("name, gstin, phone, address, upi_id").eq("id", ctx.businessId).single();
  none(r);
  const b = r.data as { name: string; gstin: string | null; phone: string | null; address: string | null; upi_id: string | null };
  return { name: b.name, gstin: b.gstin, phone: b.phone, address: b.address, upiId: b.upi_id };
}

// Claims, AMC and reminders ------------------------------------------------

export type Claim = {
  id: string; productId: string; product: string; customer: string; jobId: string | null; jobReference: string | null;
  reference: string | null; status: ClaimStatus; submittedOn: string | null; remarks: string | null; createdAt: string;
};
export type ClaimEvent = { status: ClaimStatus; note: string | null; createdAt: string };
export type AmcVisit = { id: string; dueOn: string; jobId: string | null; jobReference: string | null };
export type Amc = {
  id: string; productId: string; product: string; customer: string; startDate: string; endDate: string; termMonths: number;
  visitsPerYear: number; pricePaise: number; status: "active" | "cancelled"; cancelReason: string | null;
  paidOn: string | null; paidPaise: number | null; paidMethod: string | null; notes: string | null;
};
export type Reminder = {
  kind: "invoice_overdue" | "warranty_expiring" | "amc_expiring" | "amc_visit_due";
  subjectId: string; periodKey: string; dueOn: string; customer: string; subject: string; amountPaise: number | null; linkId: string; customerId: string;
};

const claimSelect = "id, product_id, job_id, claim_reference, status, submitted_on, remarks, created_at, products(brand, model, customers(name)), service_requests(reference)";
type ClaimRow = {
  id: string; product_id: string; job_id: string | null; claim_reference: string | null; status: ClaimStatus; submitted_on: string | null; remarks: string | null; created_at: string;
  products: { brand: string; model: string; customers: { name: string } | null } | null; service_requests: { reference: string } | null;
};
const toClaim = (r: ClaimRow): Claim => ({
  id: r.id, productId: r.product_id, product: r.products ? `${r.products.brand} ${r.products.model}` : "", customer: r.products?.customers?.name ?? "",
  jobId: r.job_id, jobReference: r.service_requests?.reference ?? null, reference: r.claim_reference, status: r.status,
  submittedOn: r.submitted_on, remarks: r.remarks, createdAt: r.created_at,
});

export async function listClaims(ctx: Context, filter: { productId?: string; jobId?: string } = {}): Promise<Claim[]> {
  if (ctx.demo) return [];
  let request = (await createClient()).from("warranty_claims").select(claimSelect).eq("business_id", ctx.businessId);
  if (filter.productId) request = request.eq("product_id", filter.productId);
  if (filter.jobId) request = request.eq("job_id", filter.jobId);
  const r = await request.order("created_at", { ascending: false }).limit(PAGE_SIZE);
  if (r.error) throw new Error("Could not load data");
  return (r.data as unknown as ClaimRow[]).map(toClaim);
}

export async function getClaim(ctx: Context, id: string): Promise<{ claim: Claim; events: ClaimEvent[] } | null> {
  if (ctx.demo || !isUuid(id)) return null;
  const db = await createClient();
  const [c, e] = await Promise.all([
    db.from("warranty_claims").select(claimSelect).eq("business_id", ctx.businessId).eq("id", id).maybeSingle(),
    db.from("claim_events").select("status, note, created_at").eq("business_id", ctx.businessId).eq("claim_id", id).order("created_at").order("id"),
  ]);
  if (c.error || e.error) throw new Error("Could not load data");
  if (!c.data) return null;
  return {
    claim: toClaim(c.data as unknown as ClaimRow),
    events: (e.data as { status: ClaimStatus; note: string | null; created_at: string }[]).map((x) => ({ status: x.status, note: x.note, createdAt: x.created_at })),
  };
}

const amcSelect = "id, product_id, start_date, end_date, term_months, visits_per_year, price_paise, status, cancel_reason, paid_on, paid_paise, paid_method, notes, products(brand, model, customers(name))";
type AmcRow = {
  id: string; product_id: string; start_date: string; end_date: string; term_months: number; visits_per_year: number; price_paise: number;
  status: "active" | "cancelled"; cancel_reason: string | null; paid_on: string | null; paid_paise: number | null; paid_method: string | null; notes: string | null;
  products: { brand: string; model: string; customers: { name: string } | null } | null;
};
const toAmc = (r: AmcRow): Amc => ({
  id: r.id, productId: r.product_id, product: r.products ? `${r.products.brand} ${r.products.model}` : "", customer: r.products?.customers?.name ?? "",
  startDate: r.start_date, endDate: r.end_date, termMonths: r.term_months, visitsPerYear: r.visits_per_year, pricePaise: r.price_paise,
  status: r.status, cancelReason: r.cancel_reason, paidOn: r.paid_on, paidPaise: r.paid_paise, paidMethod: r.paid_method, notes: r.notes,
});

export async function listAmc(ctx: Context, productId?: string): Promise<Amc[]> {
  if (ctx.demo) return [];
  let request = (await createClient()).from("amc_contracts").select(amcSelect).eq("business_id", ctx.businessId);
  if (productId) request = request.eq("product_id", productId);
  const r = await request.order("end_date", { ascending: false }).limit(PAGE_SIZE);
  if (r.error) throw new Error("Could not load data");
  return (r.data as unknown as AmcRow[]).map(toAmc);
}

export async function getAmc(ctx: Context, id: string): Promise<{ amc: Amc; visits: AmcVisit[] } | null> {
  if (ctx.demo || !isUuid(id)) return null;
  const db = await createClient();
  const [c, v] = await Promise.all([
    db.from("amc_contracts").select(amcSelect).eq("business_id", ctx.businessId).eq("id", id).maybeSingle(),
    db.from("amc_visits").select("id, due_on, job_id, service_requests(reference)").eq("business_id", ctx.businessId).eq("contract_id", id).order("due_on"),
  ]);
  if (c.error || v.error) throw new Error("Could not load data");
  if (!c.data) return null;
  return {
    amc: toAmc(c.data as unknown as AmcRow),
    visits: (v.data as unknown as { id: string; due_on: string; job_id: string | null; service_requests: { reference: string } | null }[])
      .map((x) => ({ id: x.id, dueOn: x.due_on, jobId: x.job_id, jobReference: x.service_requests?.reference ?? null })),
  };
}

export async function listReminders(ctx: Context): Promise<Reminder[]> {
  if (ctx.demo) return [];
  const r = await (await createClient()).rpc("due_reminders", { p_business_id: ctx.businessId });
  if (r.error) throw new Error("Could not load data");
  type Row = { kind: string; subject_id: string; period_key: string; due_on: string; customer: string; subject: string; amount_paise: string | number | null; link_id: string; customer_id: string };
  return ((r.data ?? []) as Row[]).map((x) => ({
    kind: x.kind as Reminder["kind"], subjectId: x.subject_id, periodKey: x.period_key, dueOn: x.due_on, customer: x.customer, subject: x.subject,
    amountPaise: x.amount_paise === null ? null : Number(x.amount_paise), linkId: x.link_id, customerId: x.customer_id,
  }));
}

// Messages -----------------------------------------------------------------

export type MessageRow = {
  id: string; customer: string | null; channel: "whatsapp" | "sms"; template: string; body: string; toPhone: string; status: string;
  skipReason: string | null; provider: "simulator" | "whatsapp_cloud"; error: string | null; createdAt: string;
};
export type InboundRow = {
  id: string; customerId: string | null; customer: string | null; fromPhone: string; body: string; kind: "opt_in" | "opt_out" | "message";
  simulated: boolean; receivedAt: string; handledAt: string | null;
};

export async function listMessages(ctx: Context): Promise<MessageRow[]> {
  if (ctx.demo) return [];
  const r = await (await createClient()).from("message_log")
    .select("id, channel, template_code, body, to_phone, status, skip_reason, provider, error, created_at, customers(name)")
    .eq("business_id", ctx.businessId).order("created_at", { ascending: false }).limit(PAGE_SIZE);
  if (r.error) throw new Error("Could not load data");
  return (r.data as unknown as { id: string; channel: "whatsapp" | "sms"; template_code: string; body: string; to_phone: string; status: string; skip_reason: string | null; provider: "simulator" | "whatsapp_cloud"; error: string | null; created_at: string; customers: { name: string } | null }[])
    .map((m) => ({ id: m.id, customer: m.customers?.name ?? null, channel: m.channel, template: m.template_code, body: m.body, toPhone: m.to_phone, status: m.status, skipReason: m.skip_reason, provider: m.provider, error: m.error, createdAt: m.created_at }));
}

export async function listInbound(ctx: Context): Promise<InboundRow[]> {
  if (ctx.demo) return [];
  const r = await (await createClient()).from("inbound_messages")
    .select("id, customer_id, from_phone, body, kind, simulated, received_at, handled_at, customers(name)")
    .eq("business_id", ctx.businessId).order("received_at", { ascending: false }).limit(PAGE_SIZE);
  if (r.error) throw new Error("Could not load data");
  return (r.data as unknown as { id: string; customer_id: string | null; from_phone: string; body: string; kind: InboundRow["kind"]; simulated: boolean; received_at: string; handled_at: string | null; customers: { name: string } | null }[])
    .map((m) => ({ id: m.id, customerId: m.customer_id, customer: m.customers?.name ?? null, fromPhone: m.from_phone, body: m.body, kind: m.kind, simulated: m.simulated, receivedAt: m.received_at, handledAt: m.handled_at }));
}

/** Whether the customer's latest consent allows a service message on each channel. */
export async function customerConsentFlags(ctx: Context, customerId: string): Promise<{ whatsapp: boolean; sms: boolean }> {
  const events = await listConsent(ctx, customerId);
  const latest = currentConsent(events);
  return { whatsapp: latest.get("whatsapp:service")?.granted === true, sms: latest.get("sms:service")?.granted === true };
}

export type BusinessSummary = { toCollectPaise: number; unpaidInvoices: number; receivedThisMonthPaise: number; visitsToday: number };

/** Money and today's visits, worked out in the database over every invoice. Owners and managers only. */
export async function businessSummary(ctx: Context): Promise<BusinessSummary> {
  if (ctx.demo) return { toCollectPaise: 0, unpaidInvoices: 0, receivedThisMonthPaise: 0, visitsToday: 0 };
  const db = await createClient();
  const { data, error } = await db.rpc("business_summary", { p_business_id: ctx.businessId, p_today: todayInIndia() });
  if (error) throw new Error("Could not load data");
  const s = data as { to_collect_paise: number; unpaid_invoices: number; received_this_month_paise: number; visits_today: number };
  return { toCollectPaise: Number(s.to_collect_paise), unpaidInvoices: Number(s.unpaid_invoices), receivedThisMonthPaise: Number(s.received_this_month_paise), visitsToday: Number(s.visits_today) };
}
