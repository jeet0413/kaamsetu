import Link from "next/link";
import { Empty, List, PageTitle } from "@/components/ui";
import { canEditCustomers } from "@/features/auth/permissions";
import { getContext } from "@/server/context";
import { listCustomers } from "@/server/data";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : "";
  const page = Math.min(Math.max(Math.trunc(Number(params.page)) || 1, 1), 1000);
  const context = await getContext();
  const { rows, hasMore } = await listCustomers(context, q, page);
  const pageLink = (n: number) => `/customers?${new URLSearchParams({ q, page: String(n) })}`;
  return (
    <>
      <PageTitle note={context.role === "technician" ? "Customers on jobs assigned to you." : undefined}>Customers</PageTitle>
      {canEditCustomers(context.role) && (
        <Link href="/customers/new" className="mb-3 flex min-h-12 items-center justify-center rounded-lg bg-teal-700 font-semibold text-white">Add customer</Link>
      )}
      <form role="search" className="mb-3 flex gap-2">
        <input type="search" name="q" defaultValue={q} aria-label="Search by name or mobile" placeholder="Name or mobile" className="min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base" />
        <button className="min-h-12 rounded-lg border border-slate-300 bg-white px-4 font-semibold">Search</button>
      </form>
      {rows.length === 0 ? <Empty>{q ? "No matching customers." : "No customers yet."}</Empty> : (
        <List>
          {rows.map((c) => (
            <li key={c.id}>
              <Link href={`/customers/${c.id}`} className="block p-3">
                <p className="font-medium">{c.name}</p>
                <p className="text-sm text-slate-600">{c.phone}</p>
              </Link>
            </li>
          ))}
        </List>
      )}
      <div className="mt-3 flex justify-between text-sm font-semibold">
        {page > 1 ? <Link href={pageLink(page - 1)} className="py-3 underline">Previous</Link> : <span />}
        {hasMore && <Link href={pageLink(page + 1)} className="py-3 underline">Next</Link>}
      </div>
    </>
  );
}
