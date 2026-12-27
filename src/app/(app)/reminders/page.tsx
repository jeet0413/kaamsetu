import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, Empty, PageTitle } from "@/components/ui";
import { canBill, canSeeInvoices } from "@/features/auth/permissions";
import { ActionForm } from "@/components/action-form";
import { sendReminderMessage } from "@/features/messaging/actions";
import { dismissReminder } from "@/features/followups/actions";
import { describeReminder } from "@/features/followups/reminder-text";
import { getContext } from "@/server/context";
import { listReminders } from "@/server/data";

export default async function RemindersPage() {
  const context = await getContext();
  if (!canSeeInvoices(context.role)) notFound();
  const reminders = await listReminders(context);
  const dismiss = canBill(context.role);
  return (
    <>
      <PageTitle note="Nothing is sent on its own. Use Message the customer to send one.">Alerts</PageTitle>
      {context.demo && <Empty>Demo mode shows no alerts. Connect Supabase to see real ones.</Empty>}
      {!context.demo && reminders.length === 0 && <Empty>Nothing needs attention today.</Empty>}
      <ul className="space-y-3">
        {reminders.map((r) => {
          const d = describeReminder(r);
          return (
            <li key={`${r.kind}-${r.subjectId}-${r.periodKey}`}>
              <Card>
                <p className="font-semibold">{d.title}</p>
                <p className="mt-1 text-sm">{d.detail}</p>
                {dismiss && (
                  <div className="mt-3">
                    <ActionForm action={sendReminderMessage} submitLabel="Message the customer">
                      <input type="hidden" name="kind" value={r.kind} />
                      <input type="hidden" name="subjectId" value={r.subjectId} />
                      <input type="hidden" name="periodKey" value={r.periodKey} />
                    </ActionForm>
                  </div>
                )}
                <div className="mt-3 flex gap-2">
                  <Link href={d.href} className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-teal-700 font-semibold text-teal-800">{d.action}</Link>
                  {dismiss && (
                    <form action={dismissReminder} className="flex-1">
                      <input type="hidden" name="kind" value={r.kind} />
                      <input type="hidden" name="subjectId" value={r.subjectId} />
                      <input type="hidden" name="periodKey" value={r.periodKey} />
                      <button className="min-h-11 w-full rounded-lg border border-slate-300 font-semibold">Dismiss</button>
                    </form>
                  )}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
    </>
  );
}
