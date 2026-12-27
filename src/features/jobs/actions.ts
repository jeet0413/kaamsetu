"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canManageJobs } from "@/features/auth/permissions";
import { announceAppointment } from "@/features/messaging/actions";
import type { FormState } from "@/features/form-state";
import { createClient } from "@/lib/supabase/server";
import { getContext } from "@/server/context";
import { jobSchema, scheduleSchema, statusSchema } from "./validation";

const DEMO = "Demo mode: nothing is saved.";

function explain(message: string): string {
  if (message.includes("Invalid job status")) return "That change is not possible from the job's current status. Reload the page.";
  if (message.includes("must be an active")) return "Choose an active technician or manager.";
  if (message.includes("cannot make this change") || message.includes("Job not found")) return "You cannot change this job.";
  if (message.includes("needs a technician")) return "Schedule the job with a technician first.";
  return "Could not save the change. Please try again.";
}

export async function createJob(_: FormState, form: FormData): Promise<FormState> {
  const context = await getContext();
  if (context.demo) return { error: DEMO };
  if (!canManageJobs(context.role)) return { error: "Your role cannot create jobs." };
  const parsed = jobSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const v = parsed.data;
  const db = await createClient();
  const { data, error } = await db.from("service_requests").insert({
    business_id: context.businessId, customer_id: v.customerId, product_id: v.productId || null,
    complaint: v.complaint, preferred_at: v.preferredAt,
    reference: "pending", // replaced by the database
  }).select("id").single();
  if (error) return { error: error.code === "23503" ? "That appliance does not belong to this customer." : "Could not create the job." };
  redirect(`/jobs/${data.id}`);
}

export async function scheduleJob(_: FormState, form: FormData): Promise<FormState> {
  const context = await getContext();
  if (context.demo) return { error: DEMO };
  const parsed = scheduleSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const { error } = await (await createClient()).rpc("schedule_job", {
    p_job_id: parsed.data.jobId, p_assigned_to: parsed.data.assignedTo, p_scheduled_at: parsed.data.scheduledAt,
  });
  if (error) return { error: explain(error.message) };
  revalidatePath(`/jobs/${parsed.data.jobId}`);
  revalidatePath("/jobs");
  const note = await announceAppointment(parsed.data.jobId);
  return { message: note ? `Scheduled. ${note}` : "Scheduled." };
}

export async function changeJobStatus(_: FormState, form: FormData): Promise<FormState> {
  const context = await getContext();
  if (context.demo) return { error: DEMO };
  const parsed = statusSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const { error } = await (await createClient()).rpc("set_job_status", {
    p_job_id: parsed.data.jobId, p_status: parsed.data.status, p_note: parsed.data.note || null,
  });
  if (error) return { error: explain(error.message) };
  revalidatePath(`/jobs/${parsed.data.jobId}`);
  revalidatePath("/jobs");
  return { message: "Updated." };
}
