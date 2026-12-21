import { notFound } from "next/navigation";
import { Empty, PageTitle } from "@/components/ui";
import { canSeeInvoices } from "@/features/auth/permissions";
import { getContext } from "@/server/context";

export default async function InvoicesPage() {
  if (!canSeeInvoices((await getContext()).role)) notFound();
  return (
    <>
      <PageTitle>Invoices and payments</PageTitle>
      <Empty>Not built yet. Invoices and UPI payments arrive in milestone 4.</Empty>
    </>
  );
}
