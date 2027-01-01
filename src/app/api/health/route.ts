import { supabaseEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/** For uptime monitors. Says only whether the app is up and the database answers; no secrets, no data. */
export async function GET() {
  const env = supabaseEnv();
  const headers = { "Cache-Control": "no-store" };
  if (!env) return Response.json({ status: "ok", database: "demo" }, { headers });
  try {
    const res = await fetch(new URL("/auth/v1/health", env.url), { headers: { apikey: env.key }, signal: AbortSignal.timeout(5000), cache: "no-store" });
    return res.ok
      ? Response.json({ status: "ok", database: "ok" }, { headers })
      : Response.json({ status: "degraded", database: "unhealthy" }, { status: 503, headers });
  } catch {
    return Response.json({ status: "degraded", database: "unreachable" }, { status: 503, headers });
  }
}
