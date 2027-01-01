"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canEditCustomers, canManageTeam } from "@/features/auth/permissions";
import { fail, gate } from "@/features/gate";
import type { FormState } from "@/features/form-state";
import { createClient } from "@/lib/supabase/server";
import { getContext } from "@/server/context";
import { isUuid } from "./search";
import { consentSchema, customerSchema } from "./validation";

async function editor() {
  const context = await getContext();
  if (context.demo) return { error: "Demo mode: nothing is saved." };
  if (!canEditCustomers(context.role)) return { error: "Your role cannot change customers." };
  return { context };
}

/** Creates a customer, or updates one when the form carries an id. */
export async function saveCustomer(_: FormState, form: FormData): Promise<FormState> {
  const { context, error: denied } = await editor();
  if (!context) return { error: denied };
  const parsed = customerSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const id = String(form.get("id") ?? "");
  if (id && !isUuid(id)) return { error: "Customer not found." };

  const db = await createClient();
  if (form.get("confirmed") !== "on") {
    let same = db.from("customers").select("name").eq("business_id", context.businessId).eq("phone", parsed.data.phone);
    if (id) same = same.neq("id", id);
    const { data, error } = await same.limit(1);
    if (error) return { error: "Could not check for duplicates. Try again." };
    // Families often share a number, so this warns and does not block.
    if (data[0]) return { error: `${data[0].name} already has this mobile number.`, confirm: "This is a different customer. Save anyway." };
  }

  const v = parsed.data;
  const row = { name: v.name, phone: v.phone, email: v.email || null, address: v.address || null, pincode: v.pincode || null };
  if (id) {
    const { data, error } = await db.from("customers").update(row).eq("business_id", context.businessId).eq("id", id).select("id");
    if (error || !data.length) return { error: "Could not save the customer." };
    revalidatePath(`/customers/${id}`);
    return { message: "Saved." };
  }
  const { data, error } = await db.from("customers").insert({ ...row, business_id: context.businessId }).select("id").single();
  if (error) return { error: "Could not save the customer." };
  redirect(`/customers/${data.id}`);
}

export async function recordConsent(_: FormState, form: FormData): Promise<FormState> {
  const { context, error: denied } = await editor();
  if (!context) return { error: denied };
  const parsed = consentSchema.safeParse(Object.fromEntries(form));
  const id = String(form.get("customerId") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  if (!isUuid(id)) return { error: "Customer not found." };
  const db = await createClient();
  const { error } = await db.from("consent_events").insert({ ...parsed.data, business_id: context.businessId, customer_id: id });
  if (error) return { error: "Could not record consent." };
  revalidatePath(`/customers/${id}`);
  return { message: "Consent recorded." };
}

/** Erases one customer's personal details. Owner only; the owner types the name. Invoices are kept by the database. */
export async function eraseCustomer(_: FormState, form: FormData): Promise<FormState> {
  const g = await gate(canManageTeam);
  if (!g.context) return { error: g.error };
  const id = String(form.get("customerId") ?? "");
  if (!isUuid(id)) return { error: "Customer not found." };
  const db = await createClient();
  const { error } = await db.rpc("erase_customer", { p_customer_id: id, p_confirm_name: String(form.get("confirmName") ?? "") });
  if (error) return fail(error);
  revalidatePath("/customers");
  redirect("/customers");
}
