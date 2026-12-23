"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/features/form-state";
import { supabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { getContext } from "@/server/context";
import { branchSchema, businessSchema } from "./validation";

export async function createBusiness(_: FormState, form: FormData): Promise<FormState> {
  if (!supabaseEnv()) return { error: "Demo mode: nothing is saved." };
  const parsed = businessSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_business", {
    p_business_name: v.businessName, p_owner_name: v.ownerName, p_branch_name: v.branchName,
    p_city: v.city, p_pincode: v.pincode, p_phone: v.phone, p_gstin: v.gstin,
  });
  if (error) return { error: "Could not save the business. Please try again." };
  redirect("/dashboard");
}

export async function addBranch(_: FormState, form: FormData): Promise<FormState> {
  const context = await getContext();
  if (context.demo) return { error: "Demo mode: nothing is saved." };
  if (context.role !== "owner") return { error: "Only the owner can add branches." };
  const parsed = branchSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const supabase = await createClient();
  const { error } = await supabase.from("branches").insert({
    business_id: context.businessId, name: parsed.data.name,
    city: parsed.data.city || null, pincode: parsed.data.pincode || null,
  });
  if (error) return { error: error.code === "23505" ? "A branch with this name already exists." : "Could not add the branch." };
  revalidatePath("/settings");
  return { message: "Branch added." };
}
