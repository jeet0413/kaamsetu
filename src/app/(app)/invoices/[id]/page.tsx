import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Qr } from "@/components/qr";
import { Card, Field, PageTitle, Select } from "@/components/ui";
import { canBill, canReversePayments, canSeeInvoices } from "@/features/auth/permissions";
import { sendInvoiceMessage } from "@/features/messaging/actions";
import { addInvoiceLine, discardInvoice, issueInvoice, recordPayment, removeInvoiceLine, reversePayment, voidInvoice } from "@/features/billing/actions";
import { GST_RATES, gstSplit, totals, upiLink } from "@/features/billing/money";
import { formatDate, formatDateTime, formatINR } from "@/lib/format";
import { getContext } from "@/server/context";
import { getBusinessProfile, getInvoice } from "@/server/data";

const METHODS = [["cash", "Cash"], ["upi", "UPI"], ["card", "Card"], ["bank_transfer", "Bank transfer"], ["other", "Other"]] as const;
const RATES = GST_RATES.map((r) => [String(r), `${r}% GST`] as const);

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getContext();
  if (!canSeeInvoices(context.role)) notFound();
  const invoice = await getInvoice(context, id);
  if (!invoice) notFound();
  const profile = await getBusinessProfile(context);
  const edit = canBill(context.role);
  const draft = invoice.status === "draft";
  const issued = invoice.status === "issued";
  const t = totals(invoice.lines.map((l) => ({ quantity: l.quantity, unitPricePaise: l.unitPricePaise, gstRatePercent: l.gstRatePercent })));
  const split = gstSplit(t.tax);
  const due = t.total - invoice.paidPaise;
  const method = (m: string) => METHODS.find(([k]) => k === m)?.[1] ?? m;
  const pay = issued && due > 0 && profile.upiId
    ? upiLink({ vpa: profile.upiId, name: invoice.businessName, amountPaise: due, note: invoice.number ?? "Invoice" })
    : null;

  return (
    <>
      <PageTitle note={`Job ${invoice.jobReference}`}>{draft ? "Draft invoice" : invoice.status === "void" ? `Cancelled ${invoice.number}` : (invoice.number ?? "")}</PageTitle>
      <Card>
        <p className="font-semibold">{invoice.businessName}</p>
        {invoice.businessAddress && <p className="text-sm">{invoice.businessAddress}</p>}
        {invoice.businessGstin ? <p className="text-sm">GSTIN {invoice.businessGstin}</p> : <p className="text-sm text-slate-600">Not registered for GST. No tax is charged.</p>}
        <hr className="my-3 border-slate-200" />
        <p className="text-sm text-slate-600">Bill to</p>
        <p className="font-medium">{invoice.customerName}</p>
        <p className="text-sm">{invoice.customerPhone}</p>
        {invoice.customerAddress && <p className="text-sm">{invoice.customerAddress}</p>}
        {invoice.issuedOn && <p className="mt-2 text-sm">Date: {formatDate(invoice.issuedOn)}</p>}
        {invoice.voidReason && <p className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">Cancelled: {invoice.voidReason}</p>}
      </Card>

      <h2 className="mt-6 mb-2 text-lg font-semibold">Items</h2>
      {invoice.lines.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm">No items yet.</p> : (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {invoice.lines.map((l) => (
            <li key={l.id} className="flex items-start justify-between gap-3 p-3 text-sm">
              <span>{l.description}<br /><span className="text-slate-600">{l.quantity} × {formatINR(l.unitPricePaise)} · {l.gstRatePercent}% GST</span></span>
              <span className="text-right">{formatINR(l.taxablePaise)}
                {edit && draft && (
                  <form action={removeInvoiceLine}>
                    <input type="hidden" name="id" value={l.id} />
                    <button className="min-h-11 underline" aria-label={`Remove ${l.description}`}>Remove</button>
                  </form>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <dl className="mt-3 space-y-1 text-sm">
        <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatINR(t.subtotal)}</dd></div>
        {t.tax > 0 && <>
          <div className="flex justify-between"><dt>CGST</dt><dd>{formatINR(split.cgst)}</dd></div>
          <div className="flex justify-between"><dt>SGST</dt><dd>{formatINR(split.sgst)}</dd></div>
        </>}
        <div className="flex justify-between text-base font-bold"><dt>Total</dt><dd>{formatINR(t.total)}</dd></div>
        {invoice.paidPaise > 0 && <div className="flex justify-between"><dt>Paid</dt><dd>{formatINR(invoice.paidPaise)}</dd></div>}
        {issued && <div className="flex justify-between font-semibold"><dt>Balance due</dt><dd>{formatINR(due)}</dd></div>}
      </dl>
      {t.tax > 0 && <p className="mt-2 text-xs text-slate-600">Tax is shown as CGST and SGST, which applies to sales within one state.</p>}

      {edit && draft && (
        <>
          <details className="mt-4">
            <summary className="min-h-11 cursor-pointer py-2 font-semibold text-teal-800">Add an item</summary>
            <Card>
              <ActionForm action={addInvoiceLine} submitLabel="Add item">
                <input type="hidden" name="invoiceId" value={invoice.id} />
                <Field label="Description" name="description" required maxLength={200} />
                <Field label="Quantity" name="quantity" inputMode="numeric" defaultValue="1" required />
                <Field label="Price each (₹)" name="price" inputMode="decimal" required />
                <Select label="GST" name="gstRate" options={RATES} defaultValue={invoice.businessGstin ? "18" : "0"} />
              </ActionForm>
            </Card>
          </details>
          <h2 className="mt-6 mb-2 text-lg font-semibold">Issue</h2>
          <Card>
            <p className="mb-3 text-sm">Issuing gives the invoice its number. After that, items cannot be changed.</p>
            <ActionForm action={issueInvoice} submitLabel="Issue invoice">
              <input type="hidden" name="id" value={invoice.id} />
            </ActionForm>
          </Card>
          <form action={discardInvoice} className="mt-3">
            <input type="hidden" name="id" value={invoice.id} />
            <button className="min-h-12 w-full rounded-lg border border-red-300 font-semibold text-red-800">Discard this draft</button>
          </form>
        </>
      )}

      {issued && (
        <>
          <h2 className="mt-6 mb-2 text-lg font-semibold">Payments</h2>
          {invoice.payments.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm">No payments recorded.</p> : (
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
              {invoice.payments.map((p) => (
                <li key={p.id} className="p-3 text-sm">
                  <span className={p.reversedAt ? "line-through" : "font-medium"}>{formatINR(p.amountPaise)} · {method(p.method)}</span>
                  <span className="text-slate-600"> · {formatDateTime(p.createdAt)}{p.reference ? ` · ${p.reference}` : ""}</span>
                  {p.reversedAt && <p className="text-red-800">Reversed: {p.reversalReason}</p>}
                  {!p.reversedAt && canReversePayments(context.role) && (
                    <details>
                      <summary className="min-h-11 cursor-pointer py-2 underline">Reverse this payment</summary>
                      <ActionForm action={reversePayment} submitLabel="Reverse payment">
                        <input type="hidden" name="id" value={p.id} />
                        <Field label="Reason" name="reason" required maxLength={300} />
                      </ActionForm>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-slate-600">Recorded by staff. Not verified with a bank or UPI app.</p>

          {edit && due > 0 && (
            <>
              {pay ? (
                <Card>
                  <p className="mb-2 text-center text-sm font-semibold">Ask the customer to pay {formatINR(due)} by UPI</p>
                  <Qr value={pay} label="UPI payment QR code" />
                  <a href={pay} className="mt-3 flex min-h-12 items-center justify-center rounded-lg border border-teal-700 font-semibold text-teal-800">Open UPI app</a>
                  <p className="mt-2 text-xs text-slate-600">After the customer pays, check your bank or UPI app, then record the payment below.</p>
                </Card>
              ) : (
                <p className="mt-3 text-sm text-slate-600">Add a UPI ID in Settings to show a UPI payment request.</p>
              )}
              <h3 className="mt-4 mb-2 font-semibold">Record a payment</h3>
              <Card>
                <ActionForm action={recordPayment} submitLabel="Record payment">
                  <input type="hidden" name="invoiceId" value={invoice.id} />
                  <Field label="Amount received (₹)" name="amount" inputMode="decimal" required />
                  <Select label="Paid by" name="method" options={METHODS} />
                  <Field label="Reference (optional)" name="reference" maxLength={100} />
                </ActionForm>
              </Card>
            </>
          )}
          {edit && due > 0 && (
            <Card>
              <ActionForm action={sendInvoiceMessage} submitLabel="Message the customer about this invoice">
                <input type="hidden" name="invoiceId" value={invoice.id} />
              </ActionForm>
            </Card>
          )}
          <a
            href={`https://wa.me/${invoice.customerPhone.replace(/\D/g, "")}?text=${encodeURIComponent(`Invoice ${invoice.number} from ${invoice.businessName}. Total ${formatINR(t.total)}, balance due ${formatINR(due)}.`)}`}
            target="_blank" rel="noreferrer"
            className="mt-4 flex min-h-12 items-center justify-center rounded-lg border border-teal-700 font-semibold text-teal-800"
          >Open WhatsApp chat yourself</a>
          {canReversePayments(context.role) && invoice.paidPaise === 0 && (
            <details className="mt-3">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold text-red-800">Cancel this invoice</summary>
              <Card>
                <ActionForm action={voidInvoice} submitLabel="Cancel invoice">
                  <input type="hidden" name="id" value={invoice.id} />
                  <Field label="Reason" name="reason" required maxLength={300} />
                </ActionForm>
              </Card>
            </details>
          )}
        </>
      )}
      <p className="mt-6 text-sm"><Link href={`/jobs/${invoice.jobId}`} className="underline">Back to job</Link></p>
    </>
  );
}
