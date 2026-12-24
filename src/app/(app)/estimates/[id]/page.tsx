import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, Field, PageTitle, Select, Textarea } from "@/components/ui";
import { canBill, canSeeInvoices } from "@/features/auth/permissions";
import { addEstimateLine, decideEstimate, discardEstimate, offerEstimate, removeEstimateLine } from "@/features/billing/actions";
import { GST_RATES, totals } from "@/features/billing/money";
import { ROUTE_NAME, WARRANTY_DISCLOSURE } from "@/features/billing/validation";
import { formatDateTime, formatINR } from "@/lib/format";
import { getContext } from "@/server/context";
import { getEstimate, type Route } from "@/server/data";

const ROUTES: Route[] = ["authorised", "independent"];
const KINDS = [["labour", "Labour"], ["part", "Part"], ["travel", "Travel"], ["other", "Other"]] as const;
const RATES = GST_RATES.map((r) => [String(r), `${r}% GST`] as const);
const STATUS: Record<string, string> = { draft: "Draft", offered: "Offered to customer", accepted: "Accepted", declined: "Declined" };

export default async function EstimatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getContext();
  if (!canSeeInvoices(context.role)) notFound();
  const estimate = await getEstimate(context, id);
  if (!estimate) notFound();
  const edit = canBill(context.role);
  const draft = estimate.status === "draft";
  const offered = estimate.status === "offered";

  return (
    <>
      <PageTitle note={`Job ${estimate.jobReference}`}>Repair estimate</PageTitle>
      <Card>
        <p className="font-semibold">Status: {STATUS[estimate.status]}</p>
        {estimate.chosenRoute && <p className="mt-1 text-sm">Customer chose: {ROUTE_NAME[estimate.chosenRoute]}</p>}
        {estimate.decisionNote && <p className="mt-1 text-sm">How it was agreed: {estimate.decisionNote}</p>}
        {estimate.decidedAt && <p className="mt-1 text-sm text-slate-600">{formatDateTime(estimate.decidedAt)}</p>}
        <p className="mt-2 text-sm"><Link href={`/jobs/${estimate.jobId}`} className="underline">Back to job</Link></p>
      </Card>

      {ROUTES.map((route) => {
        const lines = estimate.lines.filter((l) => l.route === route);
        const t = totals(lines);
        return (
          <section key={route} className="mt-6" aria-labelledby={`r-${route}`}>
            <h2 id={`r-${route}`} className="mb-2 text-lg font-semibold">{ROUTE_NAME[route]}</h2>
            <p className="mb-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{WARRANTY_DISCLOSURE[route]}</p>
            {lines.length === 0 ? <Empty>No lines yet.</Empty> : (
              <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                {lines.map((l) => (
                  <li key={l.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                    <span>{l.description}<br /><span className="text-slate-600">{l.quantity} × {formatINR(l.unitPricePaise)} · {l.gstRatePercent}% GST</span></span>
                    {edit && draft && (
                      <form action={removeEstimateLine}>
                        <input type="hidden" name="id" value={l.id} />
                        <button className="min-h-11 underline" aria-label={`Remove ${l.description}`}>Remove</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {lines.length > 0 && <p className="mt-2 text-right font-semibold">Total {formatINR(t.total)} <span className="text-sm font-normal text-slate-600">(GST {formatINR(t.tax)})</span></p>}
            {edit && draft && (
              <details className="mt-2">
                <summary className="min-h-11 cursor-pointer py-2 font-semibold text-teal-800">Add a line to this option</summary>
                <Card>
                  <ActionForm action={addEstimateLine} submitLabel="Add line">
                    <input type="hidden" name="estimateId" value={estimate.id} />
                    <input type="hidden" name="route" value={route} />
                    <Select label="Type" name="kind" options={KINDS} />
                    <Field label="Description" name="description" required maxLength={200} />
                    <Field label="Quantity" name="quantity" inputMode="numeric" defaultValue="1" required />
                    <Field label="Price each (₹)" name="price" inputMode="decimal" required />
                    <Select label="GST" name="gstRate" options={RATES} defaultValue="18" />
                  </ActionForm>
                </Card>
              </details>
            )}
          </section>
        );
      })}

      {edit && draft && (
        <>
          <h2 className="mt-6 mb-2 text-lg font-semibold">Offer to the customer</h2>
          <Card>
            <p className="mb-3 text-sm">Show the customer both options and the warranty notes above. Then mark it as offered.</p>
            <ActionForm action={offerEstimate} submitLabel="Mark as offered">
              <input type="hidden" name="id" value={estimate.id} />
            </ActionForm>
          </Card>
          <form action={discardEstimate} className="mt-3">
            <input type="hidden" name="id" value={estimate.id} />
            <input type="hidden" name="jobId" value={estimate.jobId} />
            <button className="min-h-12 w-full rounded-lg border border-red-300 font-semibold text-red-800">Discard this estimate</button>
          </form>
        </>
      )}

      {edit && offered && (
        <>
          <h2 className="mt-6 mb-2 text-lg font-semibold">Record the customer&apos;s decision</h2>
          <Card>
            <p className="mb-3 text-sm">This records what the customer told you. KaamSetu does not verify it.</p>
            <ActionForm action={decideEstimate} submitLabel="Save decision">
              <input type="hidden" name="estimateId" value={estimate.id} />
              <Select label="Decision" name="decision" options={[["accepted", "Customer accepted"], ["declined", "Customer declined"]]} />
              <Select label="Option chosen (if accepted)" name="route" options={[["", "Choose an option"], ["authorised", ROUTE_NAME.authorised], ["independent", ROUTE_NAME.independent]]} />
              <Textarea label="How did the customer agree? (for example: told me in person)" name="note" maxLength={500} />
              <label className="flex min-h-12 items-start gap-3 text-sm">
                <input type="checkbox" name="ack" className="mt-1 size-5" />
                I explained the warranty note for the chosen option to the customer.
              </label>
            </ActionForm>
          </Card>
        </>
      )}
    </>
  );
}
