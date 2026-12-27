import { notFound } from "next/navigation";
import { Empty, List, PageTitle } from "@/components/ui";
import { canSeeInvoices } from "@/features/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { getContext } from "@/server/context";
import { listMessages } from "@/server/data";

const STATUS: Record<string, string> = {
  queued: "Waiting", sent: "Sent to WhatsApp", delivered: "Delivered", read: "Read", failed: "Failed", skipped: "Not sent",
};
const WHY: Record<string, string> = { no_consent: "no consent", opted_out: "customer opted out", sms_not_configured: "SMS not set up" };

export default async function MessagesPage() {
  const context = await getContext();
  if (!canSeeInvoices(context.role)) notFound();
  const rows = await listMessages(context);
  return (
    <>
      <PageTitle note="A record of every message KaamSetu tried to send. Delivered and Read come from WhatsApp itself.">Messages</PageTitle>
      {context.demo && <Empty>Demo mode sends nothing.</Empty>}
      {!context.demo && rows.length === 0 && <Empty>No messages yet. Schedule a job or send an invoice to see them here.</Empty>}
      {rows.length > 0 && (
        <List>
          {rows.map((m) => (
            <li key={m.id} className="p-3 text-sm">
              <p className="font-medium">
                {m.customer ?? m.toPhone} <span className="font-normal text-slate-600">· {m.channel === "sms" ? "SMS" : "WhatsApp"} · {STATUS[m.status]}{m.skipReason ? ` (${WHY[m.skipReason]})` : ""}</span>
              </p>
              {m.provider === "simulator" && m.status !== "skipped" && <p className="mt-1 inline-block rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Simulated: never reached a real phone</p>}
              {m.error && <p className="mt-1 text-red-800">{m.error}</p>}
              <details className="mt-1">
                <summary className="min-h-11 cursor-pointer py-2 text-teal-800">Show the text · {formatDateTime(m.createdAt)}</summary>
                <p className="rounded-lg bg-slate-50 p-3">{m.body}</p>
              </details>
            </li>
          ))}
        </List>
      )}
    </>
  );
}
