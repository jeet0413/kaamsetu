"use client";

import { startTransition, useActionState, type ReactNode } from "react";
import type { FormState } from "@/features/form-state";

export function ActionForm({ action, submitLabel, children }: {
  action: (state: FormState, data: FormData) => Promise<FormState>;
  submitLabel: string;
  children: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form
      action={formAction}
      // Submitting by hand stops React clearing the fields, so errors are cheap to fix.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="space-y-4"
    >
      {children}
      {state.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{state.error}</p>}
      {state.message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{state.message}</p>}
      {state.confirm && (
        <label className="flex min-h-12 items-center gap-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <input type="checkbox" name="confirmed" className="size-5" />
          {state.confirm}
        </label>
      )}
      {state.link && (
        <div className="space-y-2">
          <input readOnly aria-label="Invitation link" value={state.link} onFocus={(e) => e.currentTarget.select()} className="min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base" />
          <a href={`https://wa.me/?text=${encodeURIComponent(`Join our team on KaamSetu: ${state.link}`)}`} target="_blank" rel="noreferrer" className="flex min-h-12 items-center justify-center rounded-lg border border-teal-700 font-semibold text-teal-800">
            Share on WhatsApp
          </a>
        </div>
      )}
      <button disabled={pending} className="min-h-12 w-full rounded-lg bg-teal-700 px-4 font-semibold text-white disabled:opacity-60">
        {pending ? "Please wait…" : submitLabel}
      </button>
    </form>
  );
}
