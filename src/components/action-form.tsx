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
      <button disabled={pending} className="min-h-12 w-full rounded-lg bg-teal-700 px-4 font-semibold text-white disabled:opacity-60">
        {pending ? "Please wait…" : submitLabel}
      </button>
    </form>
  );
}
