import Link from "next/link";
import { Empty, List, PageTitle } from "@/components/ui";
import { canEditProducts } from "@/features/auth/permissions";
import { checkWarranty } from "@/features/warranty/eligibility";
import { formatDate, todayInIndia } from "@/lib/format";
import { messages } from "@/lib/i18n/en-IN";
import { getContext } from "@/server/context";
import { listProducts } from "@/server/data";

export default async function ProductsPage() {
  const context = await getContext();
  const products = await listProducts(context);
  const today = todayInIndia();
  return (
    <>
      <PageTitle note={messages.warrantyDisclaimer}>Products and warranties</PageTitle>
      {canEditProducts(context.role) && (
        <Link href="/products/new" className="mb-3 flex min-h-12 items-center justify-center rounded-lg bg-teal-700 font-semibold text-white">Register appliance</Link>
      )}
      {products.length === 0 ? <Empty>No products registered yet.</Empty> : (
        <List>
          {products.map((p) => {
            const w = checkWarranty(p, today);
            const label =
              w.status === "unknown" ? w.reason
              : w.status === "expired" ? `Warranty period ended ${formatDate(w.endsOn)}`
              : `In warranty period until ${formatDate(w.endsOn)} (subject to terms)`;
            return (
              <li key={p.id}><Link href={`/products/${p.id}`} className="block p-3">
                <p className="font-medium">{p.name}</p>
                <p className="text-sm text-slate-600">{p.customer}{p.serial ? ` · ${p.serial}` : ""}</p>
                <p className={`text-sm font-medium ${w.status === "within_period" ? "text-emerald-800" : "text-slate-700"}`}>{label}</p>
              </Link></li>
            );
          })}
        </List>
      )}
    </>
  );
}
