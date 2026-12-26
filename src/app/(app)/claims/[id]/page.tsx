import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, Field, List, PageTitle, Select } from "@/components/ui";
import { canBill, canSeeInvoices } from "@/features/auth/permissions";
import { setClaimStatus } from "@/features/followups/actions";
import { CLAIM_ACTION, CLAIM_LABEL, NEXT_CLAIM_STATUS } from "@/features/followups/validation";
import { formatDate, formatDateTime } from "@/lib/format";
import { getContext } from "@/server/context";
import { getClaim } from "@/server/data";

export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getContext();
  if (!canSeeInvoices(context.role)) notFound();
  const found = await getClaim(context, id);
  if (!found) notFound();
  const { claim, events } = found;
  const next = NEXT_CLAIM_STATUS[claim.status];
  return (
    <>
      <PageTitle note={`${claim.product} · ${claim.customer}`}>Manufacturer claim</PageTitle>
      <Card>
        <p className="font-semibold">{CLAIM_LABEL[claim.status]}</p>
        {claim.reference && <p className="mt-1 text-sm">Manufacturer claim number: {claim.reference}</p>}
        {claim.submittedOn && <p className="text-sm">Last sent: {formatDate(claim.submittedOn)}</p>}
        {claim.remarks && <p className="mt-2 text-sm">{claim.remarks}</p>}
        <p className="mt-2 text-sm">
          <Link href={`/products/${claim.productId}`} className="underline">Appliance</Link>
          {claim.jobId && <> · <Link href={`/jobs/${claim.jobId}`} className="underline">Job {claim.jobReference}</Link></>}
        </p>
      </Card>
      {claim.status === "approved" && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Approval is the manufacturer&apos;s decision and was recorded by your staff. It does not change any estimate or invoice here. Update those yourself.</p>}
      {claim.status === "rejected" && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">If the manufacturer rejected this claim, offer the customer a paid repair with a new estimate.</p>}

      {canBill(context.role) && next.length > 0 && (
        <>
          <h2 className="mt-6 mb-2 text-lg font-semibold">Update the claim</h2>
          <Card>
            <ActionForm action={setClaimStatus} submitLabel="Save update">
              <input type="hidden" name="claimId" value={claim.id} />
              <Select label="What happened?" name="status" options={next.map((s) => [s, CLAIM_ACTION[s]] as const)} />
              <Field label="Manufacturer's claim number" name="reference" defaultValue={claim.reference ?? ""} maxLength={60} />
              <Field label="Note (optional)" name="note" maxLength={500} />
            </ActionForm>
          </Card>
        </>
      )}
      <p className="mt-3 text-xs text-slate-600">Photos and documents cannot be attached yet. Keep them in your own records.</p>

      <h2 className="mt-6 mb-2 text-lg font-semibold">History</h2>
      <List>
        {events.map((e, i) => (
          <li key={i} className="p-3 text-sm">
            <span className="font-medium">{CLAIM_LABEL[e.status]}</span> · {formatDateTime(e.createdAt)}
            {e.note && <p className="text-slate-600">{e.note}</p>}
          </li>
        ))}
      </List>
    </>
  );
}
