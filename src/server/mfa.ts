import { supabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

/** True when the signed-in user has finished turning on an authenticator app. */
export async function mfaEnabled(): Promise<boolean> {
  if (!supabaseEnv()) return false;
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.listFactors();
  return (data?.totp.length ?? 0) > 0;
}

/** Starts a fresh enrolment, removing half-finished ones first so they do not pile up. */
export async function startEnrolment() {
  const supabase = await createClient();
  const { data: all } = await supabase.auth.mfa.listFactors();
  for (const f of all?.all ?? []) if (f.factor_type === "totp" && f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `KaamSetu ${Date.now()}` });
  if (error || !data) throw new Error("Could not start two-step sign-in");
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}
