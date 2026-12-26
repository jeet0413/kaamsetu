"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canEditProducts } from "@/features/auth/permissions";
import { isUuid } from "@/features/customers/search";
import type { FormState } from "@/features/form-state";
import { createClient } from "@/lib/supabase/server";
import { getContext } from "@/server/context";
import { productSchema } from "./validation";

/** Creates a product, or updates one when the form carries an id. */
export async function saveProduct(_: FormState, form: FormData): Promise<FormState> {
  const context = await getContext();
  if (context.demo) return { error: "Demo mode: nothing is saved." };
  if (!canEditProducts(context.role)) return { error: "Your role cannot change products." };
  const parsed = productSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const id = String(form.get("id") ?? "");
  if (id && !isUuid(id)) return { error: "Product not found." };
  const v = parsed.data;
  const db = await createClient();

  if (v.serial) {
    let same = db.from("products").select("id, customers(name)").eq("business_id", context.businessId).ilike("brand", v.brand.replace(/[\\%_]/g, "\\$&")).eq("serial_number", v.serial);
    if (id) same = same.neq("id", id);
    const { data, error } = await same.limit(1);
    if (error) return { error: "Could not check for duplicates. Try again." };
    if (data[0]) {
      const owner = (data[0].customers as unknown as { name: string } | null)?.name ?? "another customer";
      return { error: `This serial number is already registered for ${owner}. Open that product instead: /products/${data[0].id}` };
    }
  }

  const row = {
    customer_id: v.customerId, brand: v.brand, model: v.model, serial_number: v.serial || null,
    invoice_number: v.invoiceNumber || null, purchase_date: v.purchaseDate || null, warranty_type: v.warrantyType,
    warranty_months: v.warrantyMonths === "" ? null : Number(v.warrantyMonths),
    extended_warranty_months: v.extendedMonths === "" ? 0 : Number(v.extendedMonths),
    sold_by_business: v.soldByBusiness, proof_on_file: v.proofOnFile, warranty_notes: v.notes || null,
  };
  if (id) {
    const { data, error } = await db.from("products").update(row).eq("business_id", context.businessId).eq("id", id).select("id");
    if (error || !data.length) return { error: "Could not save the product." };
    revalidatePath(`/products/${id}`);
    return { message: "Saved." };
  }
  const { data, error } = await db.from("products").insert({ ...row, business_id: context.businessId }).select("id").single();
  if (error) return { error: error.code === "23505" ? "This serial number is already registered." : "Could not save the product." };
  redirect(`/products/${data.id}`);
}
