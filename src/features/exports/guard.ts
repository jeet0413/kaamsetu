import { canBill } from "@/features/auth/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { getContext, type Context } from "@/server/context";

const json = (error: string, status: number, headers: Record<string, string> = {}) => Response.json({ error }, { status, headers });

/** Who may download business data: owners and managers, signed in, never in demo mode, and not in a loop. */
export async function exportGuard(): Promise<{ context: Context; response?: undefined } | { context?: undefined; response: Response }> {
  const context = await getContext();
  if (context.demo) return { response: json("Demo mode has no real data to download.", 403) };
  if (!canBill(context.role)) return { response: json("Your role cannot download data.", 403) };
  const limit = rateLimit(`export:${context.userId}`, 10, 60_000);
  if (!limit.ok) return { response: json("Too many downloads. Please wait a minute.", 429, { "Retry-After": String(limit.retryAfterSeconds) }) };
  return { context };
}

export const downloadHeaders = (filename: string, type: string) => ({
  "Content-Type": `${type}; charset=utf-8`,
  "Content-Disposition": `attachment; filename="${filename}"`,
  "Cache-Control": "private, no-store",
});
