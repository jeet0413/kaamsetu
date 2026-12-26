import Link from "next/link";
import { connection } from "next/server";
import { ActionForm } from "@/components/action-form";
import { Card, Field } from "@/components/ui";
import { signIn } from "@/features/auth/actions";
import { invitePath } from "@/features/auth/safe-path";
import { supabaseEnv } from "@/lib/env";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  await connection();
  const next = invitePath((await searchParams).next);
  const query = next ? `?next=${next}` : "";
  return (
    <Card>
      <h1 className="mb-4 text-xl font-bold">Sign in</h1>
      {!supabaseEnv() && (
        <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          No database is connected. <Link className="font-semibold underline" href="/dashboard">Explore the demo</Link>.
        </p>
      )}
      <ActionForm action={signIn} submitLabel="Sign in">
        {next && <input type="hidden" name="next" value={next} />}
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="current-password" minLength={8} required />
      </ActionForm>
      <p className="mt-4 text-center text-sm">New here? <Link className="font-semibold text-teal-800 underline" href={`/signup${query}`}>Create an account</Link></p>
    </Card>
  );
}
