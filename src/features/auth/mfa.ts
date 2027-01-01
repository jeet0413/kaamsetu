"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/features/form-state";
import { supabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

const CODE = /^\d{6}$/;
const BAD_CODE = "That code did not work. Open your authenticator app and enter the current 6 digits.";

async function client() {
  if (!supabaseEnv()) return null;
  return createClient();
}

/** Finishes turning on two-step sign-in: proves the person's authenticator app shows the right codes. */
export async function confirmMfaEnrolment(_: FormState, form: FormData): Promise<FormState> {
  const supabase = await client();
  if (!supabase) return { error: "Demo mode: nothing is saved." };
  const factorId = String(form.get("factorId") ?? "");
  const code = String(form.get("code") ?? "").replace(/\s/g, "");
  if (!factorId || !CODE.test(code)) return { error: "Enter the 6 digits from your authenticator app." };
  const challenge = await supabase.auth.mfa.challenge({ factorId });
  if (challenge.error) return { error: BAD_CODE };
  const verified = await supabase.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code });
  if (verified.error) return { error: BAD_CODE };
  revalidatePath("/security");
  redirect("/security");
}

/** The second step after the password, for people who have turned on two-step sign-in. */
export async function verifyMfaSignIn(_: FormState, form: FormData): Promise<FormState> {
  const supabase = await client();
  if (!supabase) return { error: "Demo mode has no accounts." };
  const code = String(form.get("code") ?? "").replace(/\s/g, "");
  if (!CODE.test(code)) return { error: "Enter the 6 digits from your authenticator app." };
  const factors = await supabase.auth.mfa.listFactors();
  const factor = factors.data?.totp[0];
  if (!factor) redirect("/dashboard");
  const result = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (result.error) return { error: BAD_CODE };
  redirect("/dashboard");
}

/** Turning it off needs a session that already passed the second step. */
export async function disableMfa(): Promise<void> {
  const supabase = await client();
  if (!supabase) return;
  const factors = await supabase.auth.mfa.listFactors();
  for (const f of factors.data?.totp ?? []) await supabase.auth.mfa.unenroll({ factorId: f.id });
  revalidatePath("/security");
  redirect("/security");
}
