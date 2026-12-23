import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Empty, PageTitle } from "@/components/ui";
import { canEditProducts } from "@/features/auth/permissions";
import { saveProduct } from "@/features/products/actions";
import { ProductFields } from "@/features/products/form-fields";
import { getContext } from "@/server/context";
import { customerOptions } from "@/server/data";

export default async function NewProductPage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const context = await getContext();
  if (!canEditProducts(context.role)) notFound();
  const customers = await customerOptions(context);
  const { customer } = await searchParams;
  return (
    <>
      <PageTitle note="Works for appliances you sold and ones you only repair.">Register appliance</PageTitle>
      {customers.length === 0 ? <Empty>Add a customer first.</Empty> : (
        <ActionForm action={saveProduct} submitLabel="Save appliance">
          <ProductFields customers={customers} customerId={customer} />
        </ActionForm>
      )}
    </>
  );
}
