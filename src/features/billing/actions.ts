"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canBill, canManageTeam, canReversePayments } from "@/features/auth/permissions";
import type { FormState } from "@/features/form-state";
import { createClient } from "@/lib/supabase/server";
import { getContext } from "@/server/context";
import { businessProfileSchema, decisionSchema, estimateLineSchema, invoiceLineSchema, paymentSchema, reasonSchema } from "./validation";
import { z } from "zod";

const DEMO = "Demo mode: nothing is saved.";
const refresh = () => revalidatePath("/", "layout");

type Ctx = Awaited<ReturnType<typeof getContext>>;
type Gate = { context: Ctx; error?: undefined } | { context?: undefined; error: string };

async function gate(check: (role: Ctx["role"]) => boolean = canBill): Promise<Gate> {
  const context = await getContext();
  if (context.demo) return { error: DEMO };
  if (!check(context.role)) return { error: "Your role cannot do this." };
  return { context };
}

/** Our own database messages (P0001) are written for users; anything else stays generic. */
function fail(error: { code?: string; message: string }): FormState {
  if (error.code === "P0001") return { error: error.message };
  if (error.code === "42501") return { error: "You cannot do that." };
  return { error: "Could not save. Please try again." };
}

const firstIssue = (e: z.ZodError) => ({ error: e.issues[0]!.message });
const uuidOf = (form: FormData, name: string) => z.uuid().safeParse(form.get(name));

// Estimates ----------------------------------------------------------------

export async function createEstimate(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const job = uuidOf(form, "jobId");
  if (!job.success) return { error: "Job not found." };
  const { data, error } = await (await createClient()).from("estimates").insert({ business_id: g.context.businessId, job_id: job.data }).select("id").single();
  if (error) return error.code === "23505" ? { error: "This job already has an open estimate." } : fail(error);
  redirect(`/estimates/${data.id}`);
}

export async function addEstimateLine(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const p = estimateLineSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const v = p.data;
  const { error } = await (await createClient()).from("estimate_lines").insert({
    business_id: g.context.businessId, estimate_id: v.estimateId, route: v.route, kind: v.kind,
    description: v.description, quantity: v.quantity, unit_price_paise: v.price, gst_rate_percent: v.gstRate,
  });
  if (error) return fail(error);
  refresh();
  return { message: "Line added." };
}

export async function removeEstimateLine(form: FormData) {
  const g = await gate();
  const id = uuidOf(form, "id");
  if (!g.context || !id.success) return;
  const { error } = await (await createClient()).from("estimate_lines").delete().eq("business_id", g.context.businessId).eq("id", id.data);
  if (error) throw new Error("Could not remove the line");
  refresh();
}

export async function discardEstimate(form: FormData) {
  const g = await gate();
  const id = uuidOf(form, "id");
  if (!g.context || !id.success) return;
  const { error } = await (await createClient()).from("estimates").delete().eq("business_id", g.context.businessId).eq("id", id.data);
  if (error) throw new Error("Could not discard the estimate");
  refresh();
  redirect(`/jobs/${String(form.get("jobId"))}`.replace(/[^/\w-]/g, ""));
}

export async function offerEstimate(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const id = uuidOf(form, "id");
  if (!id.success) return { error: "Estimate not found." };
  const { error } = await (await createClient()).rpc("offer_estimate", { p_estimate_id: id.data });
  if (error) return fail(error);
  refresh();
  return { message: "Marked as offered to the customer." };
}

export async function decideEstimate(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const p = decisionSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const v = p.data;
  const { error } = await (await createClient()).rpc("decide_estimate", {
    p_estimate_id: v.estimateId, p_decision: v.decision, p_route: v.route, p_note: v.note, p_ack: v.ack,
  });
  if (error) return fail(error);
  refresh();
  return { message: "Decision recorded." };
}

// Invoices -----------------------------------------------------------------

export async function createInvoice(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const job = uuidOf(form, "jobId");
  if (!job.success) return { error: "Job not found." };
  const { data, error } = await (await createClient()).rpc("create_invoice_from_job", { p_job_id: job.data });
  if (error) return fail(error);
  refresh();
  redirect(`/invoices/${data}`);
}

export async function addInvoiceLine(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const p = invoiceLineSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const v = p.data;
  const { error } = await (await createClient()).from("invoice_lines").insert({
    business_id: g.context.businessId, invoice_id: v.invoiceId, description: v.description,
    quantity: v.quantity, unit_price_paise: v.price, gst_rate_percent: v.gstRate,
  });
  if (error) return fail(error);
  refresh();
  return { message: "Line added." };
}

export async function removeInvoiceLine(form: FormData) {
  const g = await gate();
  const id = uuidOf(form, "id");
  if (!g.context || !id.success) return;
  const { error } = await (await createClient()).from("invoice_lines").delete().eq("business_id", g.context.businessId).eq("id", id.data);
  if (error) throw new Error("Could not remove the line");
  refresh();
}

export async function discardInvoice(form: FormData) {
  const g = await gate();
  const id = uuidOf(form, "id");
  if (!g.context || !id.success) return;
  const { error } = await (await createClient()).from("invoices").delete().eq("business_id", g.context.businessId).eq("id", id.data);
  if (error) throw new Error("Could not discard the draft");
  refresh();
  redirect("/invoices");
}

export async function issueInvoice(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  if (form.get("confirmed") !== "on") return { error: "Tick the box to confirm.", confirm: "I have checked the lines. An issued invoice cannot be edited." };
  const id = uuidOf(form, "id");
  if (!id.success) return { error: "Invoice not found." };
  const { data, error } = await (await createClient()).rpc("issue_invoice", { p_invoice_id: id.data });
  if (error) return fail(error);
  refresh();
  return { message: `Issued as ${data}.` };
}

export async function recordPayment(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const p = paymentSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const { error } = await (await createClient()).rpc("record_payment", {
    p_invoice_id: p.data.invoiceId, p_amount_paise: p.data.amount, p_method: p.data.method, p_reference: p.data.reference || null,
  });
  if (error) return fail(error);
  refresh();
  return { message: "Payment recorded." };
}

export async function reversePayment(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate(canReversePayments);
  if (!g.context) return g;
  const p = reasonSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const { error } = await (await createClient()).rpc("reverse_payment", { p_payment_id: p.data.id, p_reason: p.data.reason });
  if (error) return fail(error);
  refresh();
  return { message: "Payment reversed." };
}

export async function voidInvoice(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate(canReversePayments);
  if (!g.context) return g;
  const p = reasonSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const { error } = await (await createClient()).rpc("void_invoice", { p_invoice_id: p.data.id, p_reason: p.data.reason });
  if (error) return fail(error);
  refresh();
  return { message: "Invoice cancelled. Its number is not reused." };
}

export async function updateBusinessProfile(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate(canManageTeam);
  if (!g.context) return g;
  const p = businessProfileSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const v = p.data;
  const { data, error } = await (await createClient()).from("businesses")
    .update({ address: v.address || null, gstin: v.gstin || null, phone: v.phone || null, upi_id: v.upiId || null })
    .eq("id", g.context.businessId).select("id");
  if (error || !data.length) return { error: "Could not save the business details." };
  refresh();
  return { message: "Saved." };
}
