"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { canSeeInvoices } from "@/features/auth/permissions";
import { messages, type Role } from "@/lib/i18n/en-IN";

const ITEMS = [
  ["dashboard", "⌂"], ["jobs", "🛠"], ["customers", "👤"], ["products", "📦"], ["invoices", "₹"], ["settings", "⚙"],
] as const;

export function Nav({ role }: { role: Role }) {
  const path = usePathname();
  const items = ITEMS.filter(([key]) => key !== "invoices" || canSeeInvoices(role));
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:static md:w-52 md:shrink-0 md:border-t-0 md:border-r">
      <ul className="flex *:flex-1 md:*:flex-none md:flex-col md:gap-1 md:p-3">
        {items.map(([key, icon]) => {
          const active = path.startsWith(`/${key}`);
          return (
            <li key={key}>
              <Link
                href={`/${key}`}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center text-[11px] md:min-h-11 md:flex-row md:justify-start md:gap-3 md:rounded-lg md:px-3 md:text-sm ${active ? "font-bold text-teal-800 md:bg-teal-50" : "text-slate-600"}`}
              >
                <span aria-hidden className="text-lg">{icon}</span>
                {messages.nav[key]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
