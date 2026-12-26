import { formatDate, formatINR } from "@/lib/format";
import type { Reminder } from "@/server/data";

/** What to tell the owner, and where to look. The reminder itself is computed in the database. */
export function describeReminder(r: Reminder): { title: string; detail: string; href: string; action: string } {
  switch (r.kind) {
    case "invoice_overdue":
      return {
        title: `Unpaid invoice ${r.subject}`,
        detail: `${r.customer} still owes ${formatINR(r.amountPaise ?? 0)}. It has been unpaid since ${formatDate(r.dueOn)}.`,
        href: `/invoices/${r.linkId}`, action: "Open invoice",
      };
    case "warranty_expiring":
      return {
        title: `Warranty ending: ${r.subject}`,
        detail: `${r.customer}'s warranty period ends on ${formatDate(r.dueOn)}. This is a date check only. You could offer an AMC.`,
        href: `/products/${r.linkId}`, action: "Open appliance",
      };
    case "amc_expiring":
      return {
        title: `AMC ending: ${r.subject}`,
        detail: `${r.customer}'s AMC ends on ${formatDate(r.dueOn)}. Ask whether they want to renew.`,
        href: `/amc/${r.linkId}`, action: "Open AMC",
      };
    case "amc_visit_due":
      return {
        title: `AMC visit due: ${r.subject}`,
        detail: `${r.customer}'s maintenance visit is due on ${formatDate(r.dueOn)}.`,
        href: `/amc/${r.linkId}`, action: "Open AMC",
      };
  }
}
