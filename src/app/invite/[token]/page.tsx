import Link from "next/link";
import { connection } from "next/server";
import { ActionForm } from "@/components/action-form";
import { Card } from "@/components/ui";
import { signOut } from "@/features/auth/actions";
import { invitePath } from "@/features/auth/safe-path";
import { acceptInvitation } from "@/features/team/actions";
import { supabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  const path = invitePath(`/invite/${token}`);
  const user = path && supabaseEnv() ? (await (await createClient()).auth.getUser()).data.user : null;
  return (
    <main className="mx-auto max-w-sm px-4 py-10">
      <p className="mb-6 text-center text-3xl font-bold text-teal-800">KaamSetu</p>
      <Card>
        <h1 className="mb-3 text-xl font-bold">Join your team</h1>
        {!path ? <p>This invitation link is incomplete.</p>
        : !user ? (
          <div className="space-y-3">
            <p className="text-sm">Use the email address the invitation was sent to. If you are asked to confirm your email, open this link again afterwards.</p>
            <Link href={`/signup?next=${path}`} className="flex min-h-12 items-center justify-center rounded-lg bg-teal-700 font-semibold text-white">Create account</Link>
            <Link href={`/login?next=${path}`} className="flex min-h-12 items-center justify-center rounded-lg border border-slate-300 font-semibold">I already have an account</Link>
          </div>
        ) : (
          <>
            <p className="mb-3 text-sm">Signed in as {user.email}</p>
            <ActionForm action={acceptInvitation} submitLabel="Accept invitation">
              <input type="hidden" name="token" value={token} />
            </ActionForm>
            <form action={signOut} className="mt-3 text-center"><button className="min-h-11 text-sm underline">Use a different account</button></form>
          </>
        )}
      </Card>
    </main>
  );
}
