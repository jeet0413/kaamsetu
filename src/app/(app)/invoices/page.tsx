import Link from "next/link";
import { notFound } from "next/navigation";
import { Empty, List, PageTitle } from "@/components/ui";
import { canSeeInvoices } from "@/features/auth/permissions";
import { formatINR } from "@/lib/format";
import { getContext } from "@/server/context";
import { listInvoices } from "@/server/data";

const LABEL: Record<string, string> = { draft: "Draft", issued: "Issued", void: "Cancelled" };

export default async function InvoicesPage() {
  const context = await getContext();
  if (!canSeeInvoices(context.role)) notFound();
  const rows = await listInvoices(context);
  return (
    <>
      <PageTitle note="Payments are recorded by staff. KaamSetu does not check them with a bank.">Invoices and payments</PageTitle>
      {context.demo && <Empty>Demo mode shows no invoices. Connect Supabase to create real ones.</Empty>}
      {!context.demo && rows.length === 0 && <Empty>No invoices yet. Complete a job, then create its invoice from the job page.</Empty>}
      {rows.length > 0 && (
        <List>
          {rows.map((i) => {
            const due = i.totalPaise === null ? null : i.totalPaise - i.paidPaise;
            return (
              <li key={i.id}>
                <Link href={`/invoices/${i.id}`} className="flex min-h-14 items-center justify-between gap-3 p-3">
                  <span><span className="font-medium">{i.number ?? "Draft invoice"}</span><br /><span className="text-sm text-slate-600">{i.customer}</span></span>
                  <span className="text-right text-sm">
                    {i.totalPaise !== null && <span className="font-semibold">{formatINR(i.totalPaise)}</span>}<br />
                    {i.status === "issued" ? (due === 0 ? "Paid" : `Due ${formatINR(due ?? 0)}`) : LABEL[i.status]}
                  </span>
                </Link>
              </li>
            );
          })}
        </List>
      )}
    </>
  );
}
