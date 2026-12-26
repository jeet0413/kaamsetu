"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canManageTeam } from "@/features/auth/permissions";
import type { FormState } from "@/features/form-state";
import { createClient } from "@/lib/supabase/server";
import { fail, firstIssue, gate } from "@/features/gate";
import { amcCancelSchema, amcCreateSchema, amcPaidSchema, claimCreateSchema, claimStatusSchema, reminderSchema } from "./validation";
import { z } from "zod";

const refresh = () => revalidatePath("/", "layout");

export async function createClaim(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const p = claimCreateSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const { data, error } = await (await createClient()).rpc("create_claim", {
    p_product_id: p.data.productId, p_job_id: p.data.jobId ?? undefined, p_reference: p.data.reference || undefined, p_remarks: p.data.remarks || undefined,
  });
  if (error) return fail(error);
  refresh();
  redirect(`/claims/${data}`);
}

export async function setClaimStatus(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const p = claimStatusSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const { error } = await (await createClient()).rpc("set_claim_status", {
    p_claim_id: p.data.claimId, p_status: p.data.status, p_reference: p.data.reference || undefined, p_note: p.data.note || undefined,
  });
  if (error) return fail(error);
  refresh();
  return { message: "Claim updated." };
}

export async function createAmc(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const p = amcCreateSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const v = p.data;
  const { data, error } = await (await createClient()).rpc("create_amc_contract", {
    p_product_id: v.productId, p_start: v.start, p_term_months: v.term, p_visits_per_year: v.visits, p_price_paise: v.price, p_notes: v.notes || undefined,
  });
  if (error) return fail(error);
  refresh();
  redirect(`/amc/${data}`);
}

export async function createAmcVisitJob(form: FormData) {
  const g = await gate();
  const id = z.uuid().safeParse(form.get("visitId"));
  if (!g.context || !id.success) return;
  const { data, error } = await (await createClient()).rpc("create_amc_visit_job", { p_visit_id: id.data });
  if (error) throw new Error(error.code === "P0001" ? error.message : "Could not create the job");
  refresh();
  redirect(`/jobs/${data}`);
}

export async function markAmcPaid(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate();
  if (!g.context) return g;
  const p = amcPaidSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const { error } = await (await createClient()).rpc("mark_amc_paid", {
    p_contract_id: p.data.id, p_amount_paise: p.data.amount, p_method: p.data.method, p_paid_on: p.data.paidOn ?? undefined,
  });
  if (error) return fail(error);
  refresh();
  return { message: "Payment recorded. KaamSetu does not check it with a bank." };
}

export async function cancelAmc(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate(canManageTeam);
  if (!g.context) return g;
  const p = amcCancelSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const { error } = await (await createClient()).rpc("cancel_amc", { p_contract_id: p.data.id, p_reason: p.data.reason });
  if (error) return fail(error);
  refresh();
  return { message: "AMC cancelled." };
}

export async function dismissReminder(form: FormData) {
  const g = await gate();
  const p = reminderSchema.safeParse(Object.fromEntries(form));
  if (!g.context || !p.success) return;
  const { error } = await (await createClient()).rpc("dismiss_reminder", {
    p_business_id: g.context.businessId, p_kind: p.data.kind, p_subject_id: p.data.subjectId, p_period_key: p.data.periodKey,
  });
  // A reminder that is already gone is not an error worth showing.
  if (error && error.code !== "P0001") throw new Error("Could not dismiss the reminder");
  refresh();
}
