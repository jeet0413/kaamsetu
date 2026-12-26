import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { PageTitle } from "@/components/ui";
import { canEditCustomers } from "@/features/auth/permissions";
import { saveCustomer } from "@/features/customers/actions";
import { CustomerFields } from "@/features/customers/form-fields";
import { getContext } from "@/server/context";

export default async function NewCustomerPage() {
  if (!canEditCustomers((await getContext()).role)) notFound();
  return (
    <>
      <PageTitle note="You can record message consent after saving.">Add customer</PageTitle>
      <ActionForm action={saveCustomer} submitLabel="Save customer">
        <CustomerFields />
      </ActionForm>
    </>
  );
}
