"use server";

import { redirect } from "next/navigation";
import { supabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/features/form-state";
import { invitePath } from "./safe-path";
import { credentialsSchema } from "./validation";

const NOT_CONNECTED = "No database is connected, so accounts are unavailable in demo mode.";

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  if (!supabaseEnv()) return { error: NOT_CONNECTED };
  const parsed = credentialsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: error.code === "email_not_confirmed" ? "Confirm your email address first." : "Email or password is incorrect." };
  redirect(invitePath(form.get("next")) ?? "/dashboard");
}

export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  if (!supabaseEnv()) return { error: NOT_CONNECTED };
  const parsed = credentialsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const supabase = await createClient();
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  const { data, error } = await supabase.auth.signUp({
    ...parsed.data,
    options: site ? { emailRedirectTo: new URL("/auth/confirm", site).toString() } : undefined,
  });
  if (error) return { error: "Could not create the account. Try again, or sign in if you already have one." };
  if (!data.session) return { message: "Check your email and open the confirmation link to continue." };
  redirect(invitePath(form.get("next")) ?? "/onboarding");
}

export async function signOut() {
  if (supabaseEnv()) await (await createClient()).auth.signOut();
  redirect("/login");
}
