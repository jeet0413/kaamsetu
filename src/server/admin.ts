import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * The only place the service-role key is used. It is for webhooks, which arrive with no signed-in user.
 * Every call made with it is a database function that checks its own input; nothing else in the app uses it.
 */
export function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
