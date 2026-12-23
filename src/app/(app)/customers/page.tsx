import { Empty, List, PageTitle } from "@/components/ui";
import { getContext } from "@/server/context";
import { listCustomers, PAGE_SIZE } from "@/server/data";

export default async function CustomersPage() {
  const customers = await listCustomers(await getContext());
  return (
    <>
      <PageTitle note={`Read-only for now; adding and searching customers is milestone 1. Shows up to ${PAGE_SIZE}.`}>Customers</PageTitle>
      {customers.length === 0 ? <Empty>No customers yet.</Empty> : (
        <List>
          {customers.map((c) => (
            <li key={c.id} className="p-3">
              <p className="font-medium">{c.name}</p>
              <p className="text-sm text-slate-600">{c.phone}</p>
            </li>
          ))}
        </List>
      )}
    </>
  );
}
