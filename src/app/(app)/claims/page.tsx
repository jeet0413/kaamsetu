import Link from "next/link";
import { notFound } from "next/navigation";
import { Empty, List, PageTitle } from "@/components/ui";
import { canSeeInvoices } from "@/features/auth/permissions";
import { CLAIM_LABEL } from "@/features/followups/validation";
import { formatDate } from "@/lib/format";
import { getContext } from "@/server/context";
import { listClaims } from "@/server/data";

export default async function ClaimsPage() {
  const context = await getContext();
  if (!canSeeInvoices(context.role)) notFound();
  const claims = await listClaims(context);
  return (
    <>
      <PageTitle note="Records of claims you send to manufacturers. KaamSetu does not file them for you.">Manufacturer claims</PageTitle>
      {claims.length === 0 ? <Empty>No claims yet. Open an appliance and choose &quot;Start a manufacturer claim&quot;.</Empty> : (
        <List>
          {claims.map((c) => (
            <li key={c.id}>
              <Link href={`/claims/${c.id}`} className="block min-h-14 p-3">
                <span className="font-medium">{c.product}</span> <span className="text-sm text-slate-600">· {c.customer}</span><br />
                <span className="text-sm">{CLAIM_LABEL[c.status]}{c.reference ? ` · ${c.reference}` : ""}{c.submittedOn ? ` · sent ${formatDate(c.submittedOn)}` : ""}</span>
              </Link>
            </li>
          ))}
        </List>
      )}
    </>
  );
}
