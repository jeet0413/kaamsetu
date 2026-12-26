import { Nav } from "@/components/nav";
import { messages } from "@/lib/i18n/en-IN";
import { getContext } from "@/server/context";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const context = await getContext();
  return (
    <div className="flex min-h-dvh flex-col">
      {context.demo && <p className="bg-amber-300 px-4 py-2 text-center text-sm font-bold text-amber-950">{messages.demoBanner}</p>}
      <div className="border-b border-slate-200 bg-white px-4 py-3">
        <p className="font-bold text-teal-800">{context.businessName}</p>
        <p className="text-xs text-slate-600">{context.userName} · {messages.roles[context.role]}</p>
      </div>
      <div className="flex flex-1">
        <Nav role={context.role} />
        <main className="mx-auto w-full max-w-3xl px-4 pt-4 pb-24 md:pb-8">{children}</main>
      </div>
    </div>
  );
}
