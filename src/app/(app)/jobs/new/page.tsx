import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Empty, Field, PageTitle, Select, Textarea } from "@/components/ui";
import { canManageJobs } from "@/features/auth/permissions";
import { createJob } from "@/features/jobs/actions";
import { getContext } from "@/server/context";
import { customerOptions, getCustomer, listProducts } from "@/server/data";

export default async function NewJobPage({ searchParams }: { searchParams: Promise<{ customer?: string; product?: string }> }) {
  const context = await getContext();
  if (!canManageJobs(context.role)) notFound();
  const { customer: customerId, product: productId } = await searchParams;

  if (!customerId) {
    const customers = await customerOptions(context);
    return (
      <>
        <PageTitle>New job</PageTitle>
        {customers.length === 0 ? <Empty>Add a customer first.</Empty> : (
          <form className="space-y-4">
            <Select label="Customer" name="customer" options={customers} />
            <button className="min-h-12 w-full rounded-lg bg-teal-700 px-4 font-semibold text-white">Continue</button>
          </form>
        )}
      </>
    );
  }

  const customer = await getCustomer(context, customerId);
  if (!customer) notFound();
  const products = await listProducts(context, customerId);
  const options = [["", "Not sure or not listed"] as const, ...products.map((p) => [p.id, `${p.name}${p.serial ? ` · ${p.serial}` : ""}`] as const)];
  return (
    <>
      <PageTitle note={`${customer.name} · ${customer.phone}`}>New job</PageTitle>
      <ActionForm action={createJob} submitLabel="Create job">
        <input type="hidden" name="customerId" value={customer.id} />
        <Select label="Appliance" name="productId" options={options} defaultValue={products.some((p) => p.id === productId) ? productId : ""} />
        <Link href={`/products/new?customer=${customer.id}`} className="block min-h-11 py-2 text-sm font-semibold text-teal-800 underline">Register a new appliance first</Link>
        <Textarea label="What is the problem?" name="complaint" required />
        <Field label="Customer's preferred time (optional)" name="preferredAt" type="datetime-local" />
      </ActionForm>
    </>
  );
}
