import type { FormState } from "@/features/form-state";
import { canBill } from "@/features/auth/permissions";
import { getContext } from "@/server/context";
import type { ZodError } from "zod";

export type Ctx = Awaited<ReturnType<typeof getContext>>;
export type Gate = { context: Ctx; error?: undefined } | { context?: undefined; error: string };

export const DEMO = "Demo mode: nothing is saved.";

/** Every write action starts here: no writes in demo mode, and the role must be allowed. */
export async function gate(check: (role: Ctx["role"]) => boolean = canBill): Promise<Gate> {
  const context = await getContext();
  if (context.demo) return { error: DEMO };
  if (!check(context.role)) return { error: "Your role cannot do this." };
  return { context };
}

/** Our own database messages (P0001) are written for people; anything else stays generic. */
export function fail(error: { code?: string; message: string }): FormState {
  if (error.code === "P0001") return { error: error.message };
  if (error.code === "42501") return { error: "You cannot do that." };
  return { error: "Could not save. Please try again." };
}

export const firstIssue = (e: ZodError): FormState => ({ error: e.issues[0]!.message });
