"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { canManageTeam } from "@/features/auth/permissions";
import { invitePath } from "@/features/auth/safe-path";
import { isUuid } from "@/features/customers/search";
import type { FormState } from "@/features/form-state";
import { supabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { getContext } from "@/server/context";

const inviteSchema = z.object({
  name: z.string().trim().min(1, "Enter their name").max(80),
  email: z.string().trim().pipe(z.email("Enter a valid email address")),
  role: z.enum(["manager", "technician", "viewer"]),
  branchId: z.string().refine((v) => v === "" || isUuid(v), "Choose a branch"),
});

async function owner() {
  const context = await getContext();
  if (context.demo) return { error: "Demo mode: nothing is saved." };
  if (!canManageTeam(context.role)) return { error: "Only the owner can manage the team." };
  return { context };
}

export async function inviteStaff(_: FormState, form: FormData): Promise<FormState> {
  const { context, error: denied } = await owner();
  if (!context) return { error: denied };
  const parsed = inviteSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const db = await createClient();
  const { data: token, error } = await db.rpc("create_invitation", {
    p_business_id: context.businessId, p_email: parsed.data.email, p_display_name: parsed.data.name,
    p_role: parsed.data.role, p_branch_id: parsed.data.branchId || null,
  });
  if (error) return { error: "Could not create the invitation." };
  const site = process.env.NEXT_PUBLIC_SITE_URL || (await headers()).get("origin");
  if (!site) return { error: "Set NEXT_PUBLIC_SITE_URL so invitation links can be made." };
  revalidatePath("/settings");
  return {
    message: `Send this link to ${parsed.data.name}. It works for 7 days, only with ${parsed.data.email}, and is shown once.`,
    link: new URL(`/invite/${token}`, site).toString(),
  };
}

export async function revokeInvitation(form: FormData) {
  const { context } = await owner();
  const id = String(form.get("id") ?? "");
  if (!context || !isUuid(id)) return;
  const { error } = await (await createClient()).rpc("revoke_invitation", { p_id: id });
  if (error) throw new Error("Could not cancel the invitation");
  revalidatePath("/settings");
}

export async function updateMember(_: FormState, form: FormData): Promise<FormState> {
  const { context, error: denied } = await owner();
  if (!context) return { error: denied };
  const parsed = z.object({
    userId: z.string().refine(isUuid),
    role: z.enum(["manager", "technician", "viewer"]),
    access: z.enum(["active", "removed"]),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success || parsed.data.userId === context.userId) return { error: "That change is not allowed." };
  const db = await createClient();
  const { data, error } = await db.from("memberships")
    .update({ role: parsed.data.role, active: parsed.data.access === "active" })
    .eq("business_id", context.businessId).eq("user_id", parsed.data.userId).neq("role", "owner")
    .select("user_id");
  if (error || !data.length) return { error: "Could not update this person." };
  revalidatePath("/settings");
  return { message: "Saved." };
}

export async function acceptInvitation(_: FormState, form: FormData): Promise<FormState> {
  if (!supabaseEnv()) return { error: "Demo mode: nothing is saved." };
  const path = invitePath(`/invite/${form.get("token")}`);
  if (!path) return { error: "This invitation link is incomplete." };
  const db = await createClient();
  const { error } = await db.rpc("accept_invitation", { p_token: path.slice("/invite/".length) });
  if (error) {
    return { error: error.message.includes("already belongs")
      ? "This account already belongs to a business."
      : "This invitation is not valid for this account. Check you used the invited email, or ask for a new link." };
  }
  redirect("/dashboard");
}
