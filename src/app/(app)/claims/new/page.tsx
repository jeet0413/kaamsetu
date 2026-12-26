import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageTitle, Textarea } from "@/components/ui";
import { canBill, canSeeInvoices } from "@/features/auth/permissions";
import { createClaim } from "@/features/followups/actions";
import { messages } from "@/lib/i18n/en-IN";
import { getContext } from "@/server/context";
import { getProduct } from "@/server/data";

export default async function NewClaimPage({ searchParams }: { searchParams: Promise<{ product?: string; job?: string }> }) {
  const { product: productId, job } = await searchParams;
  const context = await getContext();
  if (!canSeeInvoices(context.role)) notFound();
  const product = productId ? await getProduct(context, productId) : null;
  if (!product) {
    return (
      <>
        <PageTitle>Start a manufacturer claim</PageTitle>
        <p>Open an appliance first, then choose &quot;Start a manufacturer claim&quot;. <Link href="/products" className="underline">Go to appliances</Link></p>
      </>
    );
  }
  return (
    <>
      <PageTitle note={`${product.name} · ${product.customer}`}>Start a manufacturer claim</PageTitle>
      <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{messages.warrantyDisclaimer} This page only keeps your records. Send the claim to the manufacturer yourself.</p>
      {canBill(context.role) ? (
        <Card>
          <ActionForm action={createClaim} submitLabel="Save claim">
            <input type="hidden" name="productId" value={product.id} />
            {job && <input type="hidden" name="jobId" value={job} />}
            <Field label="Manufacturer's claim number (add later if you do not have it yet)" name="reference" maxLength={60} />
            <Textarea label="What is the fault? (optional)" name="remarks" maxLength={500} />
          </ActionForm>
        </Card>
      ) : <p>Only owners and managers can start claims.</p>}
    </>
  );
}
