import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, PageTitle } from "@/components/ui";
import { canEditProducts } from "@/features/auth/permissions";
import { saveProduct } from "@/features/products/actions";
import { ProductFields } from "@/features/products/form-fields";
import { warrantySummary } from "@/features/warranty/summary";
import { todayInIndia } from "@/lib/format";
import { messages } from "@/lib/i18n/en-IN";
import { getContext } from "@/server/context";
import { customerOptions, getProduct } from "@/server/data";

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getContext();
  const product = await getProduct(context, id);
  if (!product) notFound();
  const summary = warrantySummary(product, todayInIndia());
  const editable = canEditProducts(context.role);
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
