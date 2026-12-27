import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, Field, List, PageTitle, Select } from "@/components/ui";
import { canBill, canManageJobs, canSeeInvoices } from "@/features/auth/permissions";
import { sendJobMessage } from "@/features/messaging/actions";
import { createEstimate, createInvoice } from "@/features/billing/actions";
import { changeJobStatus, scheduleJob } from "@/features/jobs/actions";
import { CLAIM_LABEL } from "@/features/followups/validation";
import { canCancelJob, canScheduleJob, nextStep } from "@/features/jobs/status";
import { warrantySummary } from "@/features/warranty/summary";
import { formatDateTime, todayInIndia } from "@/lib/format";
import { messages } from "@/lib/i18n/en-IN";
import { getContext } from "@/server/context";
import { customerConsentFlags, getJob, getProduct, invoiceForJob, latestEstimateForJob, listClaims, listJobEvents, listTeam } from "@/server/data";

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getContext();
  const job = await getJob(context, id);
  if (!job) notFound();
  const money = canSeeInvoices(context.role);
  const [events, product, team, estimate, invoice, claims, consent] = await Promise.all([
    listJobEvents(context, id),
    job.productId ? getProduct(context, job.productId) : null,
    canManageJobs(context.role) ? listTeam(context) : [],
    money ? latestEstimateForJob(context, id) : null,
    money ? invoiceForJob(context, id) : null,
    money ? listClaims(context, { jobId: id }) : [],
    canBill(context.role) ? customerConsentFlags(context, job.customerId) : null,
  ]);
  const billable = !["requested", "cancelled"].includes(job.status);
  const open = ["scheduled", "en_route", "arrived", "in_progress"].includes(job.status);
  const step = nextStep(job, context.role, context.userId);
  const staff = team.filter((m) => m.active && m.role !== "viewer").map((m) => [m.id, m.name] as const);
  const phone = job.customerPhone.replace(/[^\d+]/g, "");
  const summary = product ? warrantySummary(product, todayInIndia()) : null;

  return (
    <>
      <PageTitle>{job.reference}</PageTitle>
      <Card>
        <p className="font-semibold">Status: {messages.status[job.status]}</p>
        <p className="mt-2">{job.complaint}</p>
        <p className="mt-2 text-sm"><Link href={`/customers/${job.customerId}`} className="font-medium underline">{job.customer}</Link></p>
        {phone && (
          <div className="mt-2 flex gap-2">
            <a href={`tel:${phone}`} className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-slate-300 font-semibold">Call</a>
            <a href={`https://wa.me/${phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-teal-700 font-semibold text-teal-800">Open WhatsApp</a>
          </div>
        )}
        <p className="mt-3 text-sm text-slate-600">
          {job.scheduledAt ? `Visit: ${formatDateTime(job.scheduledAt)}` : "Not scheduled yet"}
          {job.assignee ? ` · ${job.assignee}` : ""}
          {job.preferredAt ? ` · Customer prefers ${formatDateTime(job.preferredAt)}` : ""}
        </p>
      </Card>

      <h2 className="mt-6 mb-2 text-lg font-semibold">Appliance and warranty</h2>
      {product && summary ? (
        <Card>
          <Link href={`/products/${product.id}`} className="font-medium underline">{product.name}</Link>
          {product.serial && <span className="text-sm text-slate-600"> · {product.serial}</span>}
          <p className="mt-2 font-semibold">{summary.headline}</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{summary.points.map((p) => <li key={p}>{p}</li>)}</ul>
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{messages.warrantyDisclaimer}</p>
          {money && (
            <div className="mt-3 space-y-2 text-sm">
              {claims.map((c) => <p key={c.id}><Link href={`/claims/${c.id}`} className="font-medium underline">Manufacturer claim</Link>: {CLAIM_LABEL[c.status]}</p>)}
              {canBill(context.role) && <Link href={`/claims/new?product=${product.id}&job=${job.id}`} className="flex min-h-11 items-center justify-center rounded-lg border border-teal-700 font-semibold text-teal-800">Start a manufacturer claim</Link>}
            </div>
          )}
        </Card>
      ) : (
        <Card><p className="text-sm">No appliance is linked to this job, so the warranty cannot be checked.</p></Card>
      )}

      {(step || canScheduleJob(context.role, job.status) || canCancelJob(context.role, job.status)) && (
        <h2 className="mt-6 mb-2 text-lg font-semibold">Actions</h2>
      )}
      {step && (
        <Card>
          <ActionForm action={changeJobStatus} submitLabel={step.label}>
            <input type="hidden" name="jobId" value={job.id} />
            <input type="hidden" name="status" value={step.status} />
            <Field label="Note (optional)" name="note" />
          </ActionForm>
        </Card>
      )}
      {canScheduleJob(context.role, job.status) && (
        <details className="mt-3" open={job.status === "requested"}>
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-teal-800">{job.status === "requested" ? "Schedule this job" : "Reschedule or reassign"}</summary>
          <Card>
            <ActionForm action={scheduleJob} submitLabel="Schedule job">
              <input type="hidden" name="jobId" value={job.id} />
              <Select label="Assign to" name="assignedTo" options={staff} defaultValue={job.assignedTo ?? undefined} />
              <Field label="Date and time" name="scheduledAt" type="datetime-local" required />
            </ActionForm>
          </Card>
        </details>
      )}
      {canCancelJob(context.role, job.status) && (
        <details className="mt-3">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-red-800">Cancel this job</summary>
          <Card>
            <ActionForm action={changeJobStatus} submitLabel="Cancel job">
              <input type="hidden" name="jobId" value={job.id} />
              <input type="hidden" name="status" value="cancelled" />
              <Field label="Reason (optional)" name="note" />
            </ActionForm>
          </Card>
        </details>
      )}
      {consent && job.status !== "requested" && job.status !== "cancelled" && (
        <>
          <h2 className="mt-6 mb-2 text-lg font-semibold">Message the customer</h2>
          <Card>
            {!consent.whatsapp && !consent.sms && <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">This customer has not agreed to messages yet, so nothing will be sent. Record their consent on the customer page.</p>}
            <div className="space-y-3">
              {job.scheduledAt && (
                <ActionForm action={sendJobMessage} submitLabel="Send appointment details">
                  <input type="hidden" name="jobId" value={job.id} />
                  <input type="hidden" name="template" value="appointment_scheduled" />
                </ActionForm>
              )}
              {job.status === "completed" && (
                <ActionForm action={sendJobMessage} submitLabel="Tell the customer the job is done">
                  <input type="hidden" name="jobId" value={job.id} />
                  <input type="hidden" name="template" value="job_completed" />
                </ActionForm>
              )}
            </div>
          </Card>
        </>
      )}
      {money && billable && (
        <>
          <h2 className="mt-6 mb-2 text-lg font-semibold">Estimate and invoice</h2>
          <Card>
            {estimate && <p className="mb-2"><Link href={`/estimates/${estimate.id}`} className="font-medium underline">View estimate</Link> <span className="text-sm text-slate-600">({estimate.status})</span></p>}
            {invoice && <p className="mb-2"><Link href={`/invoices/${invoice.id}`} className="font-medium underline">{invoice.number ?? "View draft invoice"}</Link> <span className="text-sm text-slate-600">({invoice.status})</span></p>}
            {canBill(context.role) && open && (!estimate || ["accepted", "declined"].includes(estimate.status)) && (
              <ActionForm action={createEstimate} submitLabel="Start a repair estimate">
                <input type="hidden" name="jobId" value={job.id} />
              </ActionForm>
            )}
            {canBill(context.role) && job.status === "completed" && !invoice && (
              <ActionForm action={createInvoice} submitLabel="Create invoice">
                <input type="hidden" name="jobId" value={job.id} />
              </ActionForm>
            )}
            {!estimate && !invoice && !canBill(context.role) && <p className="text-sm">Nothing yet.</p>}
          </Card>
        </>
      )}

      <h2 className="mt-6 mb-2 text-lg font-semibold">History</h2>
      <List>
        {events.map((e, i) => (
          <li key={i} className="p-3 text-sm">
            <span className="font-medium">{messages.status[e.status]}</span> · {formatDateTime(e.createdAt)}
            {e.note && <p className="text-slate-600">{e.note}</p>}
          </li>
        ))}
      </List>
    </>
  );
}
