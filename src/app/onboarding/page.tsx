import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ActionForm } from "@/components/action-form";
import { Field, PageTitle } from "@/components/ui";
import { signOut } from "@/features/auth/actions";
import { createBusiness } from "@/features/business/actions";
import { supabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export default async function OnboardingPage() {
  await connection();
  if (supabaseEnv()) {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) redirect("/login");
    const existing = await supabase.from("memberships").select("business_id").eq("user_id", data.user.id).eq("active", true).limit(1);
    if (existing.data?.length) redirect("/dashboard");
  }
  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <PageTitle note="Joining someone else's team? Open the invitation link they sent you instead.">Set up your business</PageTitle>
      <ActionForm action={createBusiness} submitLabel="Create business">
        <Field label="Business name" name="businessName" required />
        <Field label="Your name" name="ownerName" autoComplete="name" required />
        <Field label="Branch name" name="branchName" defaultValue="Main branch" required />
        <Field label="City (optional)" name="city" />
        <Field label="PIN code (optional)" name="pincode" inputMode="numeric" maxLength={6} />
        <Field label="Business mobile (optional)" name="phone" type="tel" autoComplete="tel" />
        <Field label="GSTIN (optional)" name="gstin" autoCapitalize="characters" maxLength={15} />
      </ActionForm>
      <form action={signOut} className="mt-4 text-center">
        <button className="min-h-11 text-sm underline">Sign out</button>
      </form>
    </main>
  );
}
