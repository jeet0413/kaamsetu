import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, PageTitle } from "@/components/ui";
import { canBill, canEditProducts, canSeeInvoices } from "@/features/auth/permissions";
import { saveProduct } from "@/features/products/actions";
import { ProductFields } from "@/features/products/form-fields";
import { warrantySummary } from "@/features/warranty/summary";
import { todayInIndia } from "@/lib/format";
import { messages } from "@/lib/i18n/en-IN";
import { getContext } from "@/server/context";
import { customerOptions, getProduct, listAmc, listClaims } from "@/server/data";
import { CLAIM_LABEL } from "@/features/followups/validation";
import { formatDate } from "@/lib/format";

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getContext();
  const product = await getProduct(context, id);
  if (!product) notFound();
  const summary = warrantySummary(product, todayInIndia());
  const editable = canEditProducts(context.role);
  const money = canSeeInvoices(context.role);
  const [claims, contracts] = money ? await Promise.all([listClaims(context, { productId: id }), listAmc(context, id)]) : [[], []];
  return (
    <>
      <PageTitle>{product.name}</PageTitle>
      <Card>
        <p className="text-sm text-slate-600">{product.customer}{product.serial ? ` · ${product.serial}` : ""}</p>
        <p className="mt-2 font-semibold">{summary.headline}</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          {summary.points.map((p) => <li key={p}>{p}</li>)}
        </ul>
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{messages.warrantyDisclaimer}</p>
      </Card>
      {editable && <Link href={`/jobs/new?customer=${product.customerId}&product=${product.id}`} className="mt-3 flex min-h-12 items-center justify-center rounded-lg bg-teal-700 font-semibold text-white">Create a repair job</Link>}
      {money && (
        <>
          <h2 className="mt-6 mb-2 text-lg font-semibold">Claims and AMC</h2>
          <Card>
            {claims.length === 0 && contracts.length === 0 && <p className="text-sm">No manufacturer claims or AMC contracts for this appliance.</p>}
            <ul className="space-y-2 text-sm">
              {claims.map((c) => <li key={c.id}><Link href={`/claims/${c.id}`} className="font-medium underline">Claim</Link>: {CLAIM_LABEL[c.status]}{c.reference ? ` · ${c.reference}` : ""}</li>)}
              {contracts.map((c) => <li key={c.id}><Link href={`/amc/${c.id}`} className="font-medium underline">AMC</Link>: {formatDate(c.startDate)} to {formatDate(c.endDate)}{c.status === "cancelled" ? " · Cancelled" : ""}</li>)}
            </ul>
            {canBill(context.role) && (
              <div className="mt-3 flex gap-2">
                <Link href={`/claims/new?product=${product.id}`} className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-teal-700 px-2 text-center font-semibold text-teal-800">Start a manufacturer claim</Link>
                <Link href={`/amc/new?product=${product.id}`} className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-teal-700 px-2 text-center font-semibold text-teal-800">Add an AMC</Link>
              </div>
            )}
          </Card>
        </>
      )}
      <Link href={`/customers/${product.customerId}`} className="mt-3 block min-h-11 py-2 font-semibold text-teal-800 underline">View customer</Link>
      {editable && (
        <details className="mt-3">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-teal-800">Edit details</summary>
          <Card>
            <ActionForm action={saveProduct} submitLabel="Save changes">
              <ProductFields customers={await customerOptions(context)} product={product} />
            </ActionForm>
          </Card>
        </details>
      )}
    </>
  );
}
