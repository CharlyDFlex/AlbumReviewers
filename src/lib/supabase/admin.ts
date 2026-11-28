import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";

// Server-only client authenticated with the service_role key, which bypasses
// RLS. Used solely by src/lib/search-import.ts to write albums found on
// iTunes into the catalog (the anon/user clients can't: catalog writes are
// reserved to discjockeys by RLS). Never import this from a client
// component — the key must not reach the browser. Returns null when the key
// isn't configured, so the feature degrades to a plain local search.
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createSupabaseClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
