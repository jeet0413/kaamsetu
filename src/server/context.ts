import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { supabaseEnv } from "@/lib/env";
import type { Role } from "@/lib/i18n/en-IN";
import { createClient } from "@/lib/supabase/server";

export type Context = { demo: boolean; businessId: string; businessName: string; userId: string; userName: string; role: Role };

/** The signed-in user's business and role. Redirects when there is none. */
export const getContext = cache(async (): Promise<Context> => {
  await connection();
  if (!supabaseEnv()) {
    return { demo: true, businessId: "demo", businessName: "Demo Cooling Services", userId: "u1", userName: "Priya (demo)", role: "owner" };
  }
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login");
  // Someone who turned on two-step sign-in must pass the second step before using the app.
  const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assurance.data?.nextLevel === "aal2" && assurance.data.currentLevel !== "aal2") redirect("/mfa");
  const { data, error } = await supabase
    .from("memberships")
    .select("business_id, role, display_name, businesses(name)")
    .eq("user_id", auth.user.id)
    .eq("active", true)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Could not load your business");
  if (!data) redirect("/onboarding");
  const business = data.businesses as unknown as { name: string };
  return { demo: false, businessId: data.business_id, businessName: business.name, userId: auth.user.id, userName: data.display_name, role: data.role as Role };
});
