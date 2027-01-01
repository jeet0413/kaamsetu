import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageTitle } from "@/components/ui";
import { confirmMfaEnrolment, disableMfa } from "@/features/auth/mfa";
import { getContext } from "@/server/context";
import { mfaEnabled, startEnrolment } from "@/server/mfa";

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  const context = await getContext();
  const start = (await searchParams).start === "1";
  const enabled = context.demo ? false : await mfaEnabled();
  const enrolment = !context.demo && !enabled && start ? await startEnrolment() : null;
  return (
    <>
      <PageTitle note="A second code from an authenticator app keeps your business data safe even if your password leaks.">Security</PageTitle>
      {context.demo && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Demo mode has no accounts, so there is nothing to protect here.</p>}
      {enabled && (
        <Card>
          <p className="font-semibold">Two-step sign-in is on.</p>
          <p className="mb-3 text-sm text-slate-600">You will be asked for a code each time you sign in.</p>
          <form action={disableMfa}><button className="min-h-11 w-full rounded-lg border border-red-700 font-semibold text-red-800">Turn off two-step sign-in</button></form>
        </Card>
      )}
      {!context.demo && !enabled && !enrolment && (
        <Card>
          <p className="mb-3 text-sm">Two-step sign-in is off. Owners should turn it on. You need an authenticator app such as Google Authenticator or Microsoft Authenticator.</p>
          <Link href="/security?start=1" className="flex min-h-12 items-center justify-center rounded-lg bg-teal-700 font-semibold text-white">Turn on two-step sign-in</Link>
        </Card>
      )}
      {enrolment && (
        <Card>
          <p className="mb-2 text-sm">1. In your authenticator app, scan this picture, or type the setup key.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={enrolment.qr} alt="QR code to scan with your authenticator app" className="mx-auto size-48 rounded bg-white p-2" />
          <p className="mt-2 text-center text-sm">Setup key: <code className="break-all font-mono" aria-label="Setup key">{enrolment.secret}</code></p>
          <p className="my-3 text-sm">2. Enter the 6-digit code the app shows.</p>
          <ActionForm action={confirmMfaEnrolment} submitLabel="Turn on">
            <input type="hidden" name="factorId" value={enrolment.factorId} />
            <Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required />
          </ActionForm>
        </Card>
      )}
    </>
  );
}
