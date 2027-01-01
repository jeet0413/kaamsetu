import { downloadHeaders, exportGuard } from "@/features/exports/guard";
import { toCsv } from "@/lib/csv";
import { formatDate, todayInIndia } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

const ROWS = 10_000;
const day = (iso: string | null) => (iso ? formatDate(todayInIndia(new Date(iso))) : "");
const rupees = (paise: number | null) => (paise === null ? "" : (paise / 100).toFixed(2));

type Customer = { name: string; phone: string; email: string | null; address: string | null; pincode: string | null; created_at: string };
type Invoice = { id: string; number: string | null; status: string; customer_name: string; customer_phone: string; total_paise: number | null; created_at: string };
type Payment = { invoice_id: string; amount_paise: number; method: string; reference: string | null; created_at: string; reversed_at: string | null };

export async function GET(_: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (!["customers", "invoices", "payments"].includes(kind)) return Response.json({ error: "Unknown export" }, { status: 404 });
  const { context, response } = await exportGuard();
  if (!context) return response;
  const db = await createClient();
  const fail = () => Response.json({ error: "Could not prepare the download." }, { status: 500 });
  const stamp = todayInIndia(new Date()).replaceAll("-", "");

  if (kind === "customers") {
    const r = await db.from("customers").select("name, phone, email, address, pincode, created_at").eq("business_id", context.businessId).is("erased_at", null).order("name").limit(ROWS);
    if (r.error) return fail();
    const rows = (r.data as Customer[]).map((c) => [c.name, c.phone, c.email, c.address, c.pincode, day(c.created_at)]);
    return new Response(toCsv(["Name", "Mobile", "Email", "Address", "Pincode", "Added on"], rows), { headers: downloadHeaders(`customers-${stamp}.csv`, "text/csv") });
  }

  const inv = await db.from("invoices").select("id, number, status, customer_name, customer_phone, total_paise, created_at").eq("business_id", context.businessId).order("created_at", { ascending: false }).limit(ROWS);
  if (inv.error) return fail();
  const invoices = inv.data as Invoice[];
  const pay = await db.from("payments").select("invoice_id, amount_paise, method, reference, created_at, reversed_at").eq("business_id", context.businessId).order("created_at", { ascending: false }).limit(ROWS);
  if (pay.error) return fail();
  const payments = pay.data as Payment[];
  const byId = new Map(invoices.map((i) => [i.id, i]));

  if (kind === "invoices") {
    const paid = new Map<string, number>();
    for (const p of payments) if (!p.reversed_at) paid.set(p.invoice_id, (paid.get(p.invoice_id) ?? 0) + p.amount_paise);
    const rows = invoices.map((i) => [i.number, i.status, day(i.created_at), i.customer_name, i.customer_phone, rupees(i.total_paise), rupees(paid.get(i.id) ?? 0)]);
    return new Response(toCsv(["Invoice number", "Status", "Date", "Customer", "Mobile", "Total (Rs)", "Received (Rs)"], rows), { headers: downloadHeaders(`invoices-${stamp}.csv`, "text/csv") });
  }

  const rows = payments.map((p) => [byId.get(p.invoice_id)?.number, byId.get(p.invoice_id)?.customer_name, day(p.created_at), rupees(p.amount_paise), p.method, p.reference, p.reversed_at ? "Reversed" : "Counted"]);
  return new Response(toCsv(["Invoice number", "Customer", "Date", "Amount (Rs)", "Method", "Reference", "State"], rows), { headers: downloadHeaders(`payments-${stamp}.csv`, "text/csv") });
}
