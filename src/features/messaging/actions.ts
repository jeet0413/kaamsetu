"use server";

import { revalidatePath } from "next/cache";
import { canManageTeam } from "@/features/auth/permissions";
import { normaliseIndianMobile } from "@/features/business/validation";
import type { FormState } from "@/features/form-state";
import { fail, firstIssue, gate } from "@/features/gate";
import { formatDate, formatDateTime, formatINR, todayInIndia } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { getBusinessProfile, getInvoice, getJob, listReminders } from "@/server/data";
import { sendToCustomer, type Outcome } from "./dispatch";
import { handledSchema, invoiceMessageSchema, jobMessageSchema, reminderMessageSchema, settingsSchema, simulateSchema } from "./validation";

const refresh = () => revalidatePath("/", "layout");
const reply = (o: Outcome): FormState => (o.state === "skipped" || o.state === "failed" ? { error: o.message } : { message: o.message });

export async function sendJobMessage(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const p = jobMessageSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const job = await getJob(g.context, p.data.jobId);
  if (!job) return { error: "Job not found." };
  if (p.data.template === "appointment_scheduled" && !job.scheduledAt) return { error: "Schedule the job first." };
  const values = p.data.template === "appointment_scheduled"
    ? [job.customer, job.reference, formatDateTime(job.scheduledAt!)]
    : [job.customer, job.reference, g.context.businessName];
  const outcome = await sendToCustomer(g.context, {
    customerId: job.customerId, template: p.data.template, values,
    related: { kind: "job", id: job.id }, dedupeKey: `${p.data.template}:${job.id}:${job.scheduledAt ?? "done"}`,
  });
  refresh();
  return reply(outcome);
}

/** Called after a job is scheduled. Never blocks or fails the scheduling itself. */
export async function announceAppointment(jobId: string): Promise<string> {
  const g = await gate();
  if (!g.context) return "";
  try {
    const job = await getJob(g.context, jobId);
    if (!job?.scheduledAt) return "";
    const o = await sendToCustomer(g.context, {
      customerId: job.customerId, template: "appointment_scheduled", values: [job.customer, job.reference, formatDateTime(job.scheduledAt)],
      related: { kind: "job", id: job.id }, dedupeKey: `appointment_scheduled:${job.id}:${job.scheduledAt}`,
    });
    return o.message;
  } catch {
    return "The customer message could not be queued.";
  }
}

export async function sendInvoiceMessage(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const p = invoiceMessageSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const invoice = await getInvoice(g.context, p.data.invoiceId);
  if (!invoice || invoice.status !== "issued" || !invoice.number) return { error: "Issue the invoice first." };
  const total = invoice.lines.reduce((n, l) => n + l.taxablePaise + l.taxPaise, 0);
  const due = total - invoice.paidPaise;
  if (due <= 0) return { error: "This invoice is fully paid." };
  const profile = await getBusinessProfile(g.context);
  const amount = formatINR(due).replace("₹", "");
  const outcome = await sendToCustomer(g.context, {
    customerId: invoice.customerId,
    ...(profile.upiId
      ? { template: "invoice_ready" as const, values: [invoice.customerName, invoice.number, invoice.businessName, amount, profile.upiId] }
      : { template: "invoice_ready_no_upi" as const, values: [invoice.customerName, invoice.number, invoice.businessName, amount] }),
    related: { kind: "invoice", id: invoice.id }, dedupeKey: `invoice_ready:${invoice.id}:${todayInIndia()}`,
  });
  refresh();
  return reply(outcome);
}

export async function sendReminderMessage(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const p = reminderMessageSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  // The reminder is looked up again here, so the text and the customer always come from the database.
  const r = (await listReminders(g.context)).find((x) => x.kind === p.data.kind && x.subjectId === p.data.subjectId && x.periodKey === p.data.periodKey);
  if (!r) return { error: "That reminder is no longer due." };
  const today = todayInIndia();
  const base = { customerId: r.customerId, related: { kind: "reminder" as const, id: r.subjectId } };
  const key = `reminder:${r.kind}:${r.subjectId}:${r.kind === "invoice_overdue" ? today : r.periodKey}`;
  const outcome = await sendToCustomer(g.context, (() => {
    switch (r.kind) {
      case "invoice_overdue": return { ...base, template: "payment_reminder" as const, values: [g.context.businessName, r.subject, formatINR(r.amountPaise ?? 0).replace("₹", "")], dedupeKey: key };
      case "warranty_expiring": return { ...base, template: "warranty_expiry_reminder" as const, values: [r.customer, r.subject, formatDate(r.dueOn)], dedupeKey: key };
      case "amc_expiring": return { ...base, template: "amc_expiry_reminder" as const, values: [r.customer, r.subject, formatDate(r.dueOn)], dedupeKey: key };
      case "amc_visit_due": return { ...base, template: "amc_visit_reminder" as const, values: [r.customer, r.subject, formatDate(r.dueOn)], dedupeKey: key };
    }
  })());
  refresh();
  return reply(outcome);
}

export async function simulateInbound(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const p = simulateSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const from = normaliseIndianMobile(p.data.from);
  if (!from) return { error: "Enter a 10-digit Indian mobile number." };
  const { error } = await (await createClient()).rpc("simulate_inbound", { p_business_id: g.context.businessId, p_from: from, p_body: p.data.body });
  if (error) return fail(error);
  refresh();
  return { message: "Added to the inbox as a simulated message. It does not change anyone's consent." };
}

export async function markInboundHandled(form: FormData) {
  const g = await gate();
  const p = handledSchema.safeParse(Object.fromEntries(form));
  if (!g.context || !p.success) return;
  const { error } = await (await createClient()).rpc("mark_inbound_handled", { p_id: p.data.id });
  if (error) throw new Error("Could not update the message");
  refresh();
}

export async function saveMessagingSettings(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate(canManageTeam);
  if (!g.context) return g;
  const p = settingsSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const { error } = await (await createClient()).rpc("save_messaging_settings", { p_business_id: g.context.businessId, p_phone_number_id: p.data.phoneNumberId });
  if (error) return fail(error);
  refresh();
  return { message: "Saved." };
}
