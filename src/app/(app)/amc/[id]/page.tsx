import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageTitle, Select } from "@/components/ui";
import { canBill, canManageTeam, canSeeInvoices } from "@/features/auth/permissions";
import { cancelAmc, createAmcVisitJob, markAmcPaid } from "@/features/followups/actions";
import { formatDate, formatINR, todayInIndia } from "@/lib/format";
import { getContext } from "@/server/context";
import { getAmc } from "@/server/data";

const METHODS = [["cash", "Cash"], ["upi", "UPI"], ["card", "Card"], ["bank_transfer", "Bank transfer"], ["other", "Other"]] as const;
const dayAfter = (iso: string) => new Date(Date.parse(iso) + 86_400_000).toISOString().slice(0, 10);

export default async function AmcDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getContext();
  if (!canSeeInvoices(context.role)) notFound();
  const found = await getAmc(context, id);
  if (!found) notFound();
  const { amc, visits } = found;
  const today = todayInIndia();
  const active = amc.status === "active";
  const edit = canBill(context.role);
  return (
    <>
      <PageTitle note={`${amc.product} · ${amc.customer}`}>AMC contract</PageTitle>
      <Card>
        <p className="font-semibold">{!active ? "Cancelled" : amc.endDate < today ? "Ended" : "Active"}</p>
        <p className="mt-1 text-sm">{formatDate(amc.startDate)} to {formatDate(amc.endDate)} · {amc.visitsPerYear} visit{amc.visitsPerYear > 1 ? "s" : ""} a year</p>
        <p className="text-sm">Price {formatINR(amc.pricePaise)}{amc.paidOn ? ` · Marked paid ${formatINR(amc.paidPaise ?? 0)} on ${formatDate(amc.paidOn)}` : " · Not marked paid"}</p>
        {amc.notes && <p className="mt-2 text-sm">{amc.notes}</p>}
        {amc.cancelReason && <p className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">Cancelled: {amc.cancelReason}</p>}
        <p className="mt-2 text-sm"><Link href={`/products/${amc.productId}`} className="underline">Appliance</Link></p>
      </Card>

      <h2 className="mt-6 mb-2 text-lg font-semibold">Visits</h2>
      <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {visits.map((v) => (
          <li key={v.id} className="flex items-center justify-between gap-3 p-3 text-sm">
            <span>
              Due {formatDate(v.dueOn)}
              {!v.jobId && active && v.dueOn < today && <span className="text-red-800"> · overdue</span>}
            </span>
            {v.jobId ? <Link href={`/jobs/${v.jobId}`} className="font-medium underline">Job {v.jobReference}</Link> : edit && active ? (
              <form action={createAmcVisitJob}>
                <input type="hidden" name="visitId" value={v.id} />
                <button className="min-h-11 rounded-lg border border-teal-700 px-3 font-semibold text-teal-800">Create job</button>
              </form>
            ) : <span className="text-slate-600">No job yet</span>}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-slate-600">Jobs are created when you choose, not automatically.</p>

      {edit && active && !amc.paidOn && (
        <>
          <h2 className="mt-6 mb-2 text-lg font-semibold">Mark as paid</h2>
          <Card>
            <p className="mb-3 text-sm">Records what the customer paid for this contract. It is not checked with a bank.</p>
            <ActionForm action={markAmcPaid} submitLabel="Mark as paid">
              <input type="hidden" name="id" value={amc.id} />
              <Field label="Amount received (₹)" name="amount" inputMode="decimal" defaultValue={(amc.pricePaise / 100).toFixed(2)} required />
              <Select label="Paid by" name="method" options={METHODS} />
              <Field label="Date received" name="paidOn" type="date" defaultValue={today} />
            </ActionForm>
          </Card>
        </>
      )}
      {edit && (
        <Link href={`/amc/new?product=${amc.productId}&start=${dayAfter(amc.endDate)}`} className="mt-4 flex min-h-12 items-center justify-center rounded-lg border border-teal-700 font-semibold text-teal-800">Renew from {formatDate(dayAfter(amc.endDate))}</Link>
      )}
      {canManageTeam(context.role) && active && (
        <details className="mt-3">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-red-800">Cancel this AMC</summary>
          <Card>
            <ActionForm action={cancelAmc} submitLabel="Cancel AMC">
              <input type="hidden" name="id" value={amc.id} />
              <Field label="Reason" name="reason" required maxLength={300} />
            </ActionForm>
          </Card>
        </details>
      )}
    </>
  );
}
