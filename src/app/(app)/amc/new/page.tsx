import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageTitle, Select, Textarea } from "@/components/ui";
import { canBill, canSeeInvoices } from "@/features/auth/permissions";
import { createAmc } from "@/features/followups/actions";
import { todayInIndia } from "@/lib/format";
import { getContext } from "@/server/context";
import { getProduct } from "@/server/data";

export default async function NewAmcPage({ searchParams }: { searchParams: Promise<{ product?: string; start?: string }> }) {
  const { product: productId, start } = await searchParams;
  const context = await getContext();
  if (!canSeeInvoices(context.role)) notFound();
  const product = productId ? await getProduct(context, productId) : null;
  if (!product) {
    return (
      <>
        <PageTitle>Add an AMC</PageTitle>
        <p>Open an appliance first, then choose &quot;Add an AMC&quot;. <Link href="/products" className="underline">Go to appliances</Link></p>
      </>
    );
  }
  return (
    <>
      <PageTitle note={`${product.name} · ${product.customer}`}>Add an AMC</PageTitle>
      {canBill(context.role) ? (
        <Card>
          <ActionForm action={createAmc} submitLabel="Create AMC">
            <input type="hidden" name="productId" value={product.id} />
            <Field label="Starts on" name="start" type="date" defaultValue={start && /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : todayInIndia()} required />
            <Select label="Length" name="term" options={[["12", "1 year"], ["24", "2 years"], ["36", "3 years"]]} />
            <Select label="Visits each year" name="visits" options={[["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"]]} defaultValue="2" />
            <Field label="Price (₹)" name="price" inputMode="decimal" required />
            <Textarea label="Notes (optional)" name="notes" maxLength={300} />
          </ActionForm>
        </Card>
      ) : <p>Only owners and managers can add AMC contracts.</p>}
    </>
  );
}
