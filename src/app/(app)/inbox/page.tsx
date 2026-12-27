import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, Field, List, PageTitle } from "@/components/ui";
import { canBill, canSeeInvoices } from "@/features/auth/permissions";
import { markInboundHandled, simulateInbound } from "@/features/messaging/actions";
import { formatDateTime } from "@/lib/format";
import { getContext } from "@/server/context";
import { listInbound } from "@/server/data";

const KIND = { opt_in: "Asked to subscribe", opt_out: "Asked to stop messages", message: "Message" } as const;

export default async function InboxPage() {
  const context = await getContext();
  if (!canSeeInvoices(context.role)) notFound();
  const rows = await listInbound(context);
  const edit = canBill(context.role);
  return (
    <>
      <PageTitle note="Messages customers send to your WhatsApp number. Nothing here creates a job on its own.">Inbox</PageTitle>
      {context.demo && <Empty>Demo mode has no messages.</Empty>}
      {!context.demo && rows.length === 0 && <Empty>No messages yet. They appear once WhatsApp is connected, or when you test below.</Empty>}
      {rows.length > 0 && (
        <List>
          {rows.map((m) => (
            <li key={m.id} className={`p-3 text-sm ${m.handledAt ? "opacity-60" : ""}`}>
              <p className="font-medium">{m.customer ?? m.fromPhone} <span className="font-normal text-slate-600">· {formatDateTime(m.receivedAt)}</span></p>
              <p className="mt-1 text-xs text-slate-600">
                {KIND[m.kind]}{m.simulated ? " · simulated test" : ""}{!m.customerId ? " · number not in your customers" : ""}
              </p>
              <p className="mt-1 rounded-lg bg-slate-50 p-3">{m.body}</p>
              {edit && !m.handledAt && (
                <div className="mt-2 flex gap-2">
                  {m.customerId
                    ? <Link href={`/jobs/new?customer=${m.customerId}`} className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-teal-700 font-semibold text-teal-800">Create a job</Link>
                    : <Link href={`/customers/new?phone=${encodeURIComponent(m.fromPhone)}`} className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-teal-700 font-semibold text-teal-800">Add as customer</Link>}
                  <form action={markInboundHandled} className="flex-1">
                    <input type="hidden" name="id" value={m.id} />
                    <button className="min-h-11 w-full rounded-lg border border-slate-300 font-semibold">Mark as done</button>
                  </form>
                </div>
              )}
            </li>
          ))}
        </List>
      )}
      {edit && (
        <details className="mt-6">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-teal-800">Test the inbox with a made-up message</summary>
          <Card>
            <p className="mb-3 text-sm">Adds a message labelled as simulated. A simulated message never changes anyone&apos;s consent.</p>
            <ActionForm action={simulateInbound} submitLabel="Add test message">
              <Field label="Customer's mobile number" name="from" type="tel" required />
              <Field label="Message" name="body" maxLength={500} required />
            </ActionForm>
          </Card>
        </details>
      )}
    </>
  );
}
