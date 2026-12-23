import type { ComponentProps, ReactNode } from "react";

export function PageTitle({ children, note }: { children: ReactNode; note?: string }) {
  return (
    <header className="mb-4">
      <h1 className="text-2xl font-bold">{children}</h1>
      {note && <p className="mt-1 text-sm text-slate-600">{note}</p>}
    </header>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4">{children}</div>;
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">{children}</ul>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-slate-600">{children}</p>;
}

export function Field({ label, ...props }: { label: string } & ComponentProps<"input">) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {/* 16px text stops iOS Safari zooming on focus. */}
      <input {...props} className="min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base" />
    </label>
  );
}

export function Select({ label, options, ...props }: { label: string; options: readonly (readonly [string, string])[] } & ComponentProps<"select">) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      <select {...props} className="min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base">
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  );
}

export function Textarea({ label, ...props }: { label: string } & ComponentProps<"textarea">) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      <textarea rows={3} {...props} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base" />
    </label>
  );
}
