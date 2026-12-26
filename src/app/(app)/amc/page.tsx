import Link from "next/link";
import { notFound } from "next/navigation";
import { Empty, List, PageTitle } from "@/components/ui";
import { canSeeInvoices } from "@/features/auth/permissions";
import { formatDate, todayInIndia } from "@/lib/format";
import { getContext } from "@/server/context";
import { listAmc } from "@/server/data";

export default async function AmcPage() {
  const context = await getContext();
  if (!canSeeInvoices(context.role)) notFound();
  const contracts = await listAmc(context);
  const today = todayInIndia();
  return (
    <>
      <PageTitle note="Yearly maintenance contracts and their visits.">AMC contracts</PageTitle>
      {contracts.length === 0 ? <Empty>No AMC contracts yet. Open an appliance and choose &quot;Add an AMC&quot;.</Empty> : (
        <List>
          {contracts.map((c) => (
            <li key={c.id}>
              <Link href={`/amc/${c.id}`} className="block min-h-14 p-3">
                <span className="font-medium">{c.product}</span> <span className="text-sm text-slate-600">· {c.customer}</span><br />
                <span className="text-sm">
                  {c.status === "cancelled" ? "Cancelled" : c.endDate < today ? "Ended" : "Active"} · {formatDate(c.startDate)} to {formatDate(c.endDate)}{c.paidOn ? " · Paid" : " · Not marked paid"}
                </span>
              </Link>
            </li>
          ))}
        </List>
      )}
    </>
  );
}
