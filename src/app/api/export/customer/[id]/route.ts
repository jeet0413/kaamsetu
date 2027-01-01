import { downloadHeaders, exportGuard } from "@/features/exports/guard";
import { isUuid } from "@/features/customers/search";
import { createClient } from "@/lib/supabase/server";

/** Everything held about one customer, as JSON. The database function checks the role and logs the export. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return Response.json({ error: "Customer not found" }, { status: 404 });
  const { context, response } = await exportGuard();
  if (!context) return response;
  const db = await createClient();
  const { data, error } = await db.rpc("export_customer", { p_customer_id: id });
  if (error) return Response.json({ error: error.code === "42501" ? "Customer not found" : "Could not prepare the download." }, { status: error.code === "42501" ? 404 : 500 });
  return new Response(JSON.stringify(data, null, 2), { headers: downloadHeaders(`customer-data-${id.slice(0, 8)}.json`, "application/json") });
}
