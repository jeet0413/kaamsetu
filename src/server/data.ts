/** Reads are scoped by row level security; the business filter covers users in several businesses. */
import type { JobStatus, Role } from "@/lib/i18n/en-IN";
import { createClient } from "@/lib/supabase/server";
import type { Context } from "./context";
import * as demo from "./demo-data";

export type Customer = { id: string; name: string; phone: string };
export type Job = { id: string; reference: string; customer: string; complaint: string; status: JobStatus };
export type Product = { id: string; name: string; customer: string; serial: string | null; purchaseDate: string | null; warrantyMonths: number | null; extendedMonths: number };
export type Branch = { id: string; name: string; city: string | null; pincode: string | null };
export type Member = { id: string; name: string; role: Role };

export const PAGE_SIZE = 50;

function unwrap<T>(result: { data: T | null; error: unknown }): T {
  if (result.error || result.data === null) throw new Error("Could not load data");
  return result.data;
}

export async function listCustomers(ctx: Context): Promise<Customer[]> {
  if (ctx.demo) return demo.demoCustomers;
  const db = await createClient();
  return unwrap(await db.from("customers").select("id, name, phone").eq("business_id", ctx.businessId).order("name").limit(PAGE_SIZE));
}

export async function listJobs(ctx: Context): Promise<Job[]> {
  if (ctx.demo) return demo.demoJobs();
  const db = await createClient();
  const rows = unwrap(await db.from("service_requests").select("id, reference, complaint, status, customers(name)").eq("business_id", ctx.businessId).order("created_at", { ascending: false }).limit(PAGE_SIZE));
  return rows.map((r) => ({ id: r.id, reference: r.reference, complaint: r.complaint, status: r.status as JobStatus, customer: (r.customers as unknown as { name: string } | null)?.name ?? "" }));
}

export async function listProducts(ctx: Context): Promise<Product[]> {
  if (ctx.demo) return demo.demoProducts();
  const db = await createClient();
  const rows = unwrap(await db.from("products").select("id, brand, model, serial_number, purchase_date, warranty_months, extended_warranty_months, customers(name)").eq("business_id", ctx.businessId).order("created_at", { ascending: false }).limit(PAGE_SIZE));
  return rows.map((r) => ({
    id: r.id, name: `${r.brand} ${r.model}`, serial: r.serial_number, purchaseDate: r.purchase_date,
    warrantyMonths: r.warranty_months, extendedMonths: r.extended_warranty_months,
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
  const rows = unwrap(await db.from("memberships").select("user_id, display_name, role").eq("business_id", ctx.businessId).eq("active", true));
  return rows.map((r) => ({ id: r.user_id, name: r.display_name, role: r.role as Role }));
}
