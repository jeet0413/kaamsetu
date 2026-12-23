import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, Field, List, PageTitle, Select } from "@/components/ui";
import { canEditCustomers } from "@/features/auth/permissions";
import { recordConsent, saveCustomer } from "@/features/customers/actions";
import { CHANNELS, currentConsent, PURPOSES } from "@/features/customers/consent";
import { CustomerFields } from "@/features/customers/form-fields";
import { formatDate, todayInIndia } from "@/lib/format";
import { messages } from "@/lib/i18n/en-IN";
import { getContext } from "@/server/context";
import { getCustomer, listConsent, listJobs, listProducts } from "@/server/data";

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getContext();
  const customer = await getCustomer(context, id);
  if (!customer) notFound();
  const [events, products, jobs] = await Promise.all([listConsent(context, id), listProducts(context, id), listJobs(context, id)]);
  const consent = currentConsent(events);
  const editable = canEditCustomers(context.role);
  // Consent history is not visible to technicians.
  const showConsent = context.role !== "technician";
  return (
    <>
      <PageTitle>{customer.name}</PageTitle>
      <Card>
        <a href={`tel:${customer.phone.replace(/\s/g, "")}`} className="block py-2 font-semibold text-teal-800 underline">{customer.phone}</a>
        {customer.email && <p className="text-sm">{customer.email}</p>}
        {(customer.address || customer.pincode) && <p className="text-sm text-slate-600">{[customer.address, customer.pincode].filter(Boolean).join(" ")}</p>}
      </Card>

      {showConsent && (
        <section className="mt-6">
          <h2 className="mb-2 text-lg font-semibold">Message consent</h2>
          <List>
            {Object.entries(CHANNELS).flatMap(([channel, channelName]) =>
              Object.entries(PURPOSES).map(([purpose, purposeName]) => {
                const event = consent.get(`${channel}:${purpose}`);
                return (
                  <li key={channel + purpose} className="p-3 text-sm">
                    <span className="font-medium">{channelName} · {purposeName}: </span>
                    {event ? `${event.granted ? "Allowed" : "Withdrawn"} on ${formatDate(todayInIndia(new Date(event.createdAt)))} (${event.source})` : "Not recorded"}
                  </li>
                );
              }),
            )}
          </List>
          {editable && (
            <details className="mt-3">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold text-teal-800">Record or withdraw consent</summary>
              <Card>
                <ActionForm action={recordConsent} submitLabel="Save consent">
                  <input type="hidden" name="customerId" value={customer.id} />
                  <Select label="Channel" name="channel" options={Object.entries(CHANNELS)} />
                  <Select label="Purpose" name="purpose" options={Object.entries(PURPOSES)} />
                  <Select label="Decision" name="granted" options={[["yes", "Customer agrees"], ["no", "Customer says no or withdraws"]]} />
                  <Field label="How did they tell you?" name="source" placeholder="Asked at the shop counter" required />
                </ActionForm>
              </Card>
            </details>
          )}
        </section>
      )}

      <h2 className="mt-6 mb-2 text-lg font-semibold">Products</h2>
      {products.length === 0 ? <Empty>No products registered.</Empty> : (
        <List>{products.map((p) => <li key={p.id}><Link href={`/products/${p.id}`} className="block p-3">{p.name}<span className="text-sm text-slate-600"> {p.serial}</span></Link></li>)}</List>
      )}
      {editable && <Link href={`/products/new?customer=${customer.id}`} className="mt-2 block min-h-11 py-2 font-semibold text-teal-800 underline">Register an appliance</Link>}
      <h2 className="mt-6 mb-2 text-lg font-semibold">Jobs</h2>
      {editable && <Link href={`/jobs/new?customer=${customer.id}`} className="mb-2 block min-h-11 py-2 font-semibold text-teal-800 underline">Create a job</Link>}
      {jobs.length === 0 ? <Empty>No jobs yet.</Empty> : (
        <List>{jobs.map((j) => <li key={j.id}><Link href={`/jobs/${j.id}`} className="block p-3 text-sm">{j.reference} · {messages.status[j.status]} · {j.complaint}</Link></li>)}</List>
      )}

      {editable && (
        <details className="mt-6">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-teal-800">Edit details</summary>
          <Card>
            <ActionForm action={saveCustomer} submitLabel="Save changes">
              <CustomerFields customer={customer} />
            </ActionForm>
          </Card>
        </details>
      )}
    </>
  );
}
