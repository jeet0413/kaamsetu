import { connection } from "next/server";
import { ActionForm } from "@/components/action-form";
import { Card, Field } from "@/components/ui";
import { verifyMfaSignIn } from "@/features/auth/mfa";

export default async function MfaPage() {
  await connection();
  return (
    <Card>
      <h1 className="mb-2 text-xl font-bold">Two-step sign-in</h1>
      <p className="mb-4 text-sm text-slate-600">Open your authenticator app and enter the 6-digit code for KaamSetu.</p>
      <ActionForm action={verifyMfaSignIn} submitLabel="Continue">
        <Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required />
      </ActionForm>
    </Card>
  );
}
