import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function supabaseUrl(): string {
  const url = process.env.SUPABASE_URL?.trim();
  if (!url) throw new Error("SUPABASE_URL must be set");
  return url;
}

/**
 * The public client. Used for the operations a browser could perform on its own (sign in, sign
 * up, recovery) so Supabase's own abuse protection applies on top of our rate limiter.
 */
export function anonClient(): SupabaseClient {
  const key = process.env.SUPABASE_ANON_KEY?.trim();
  if (!key) throw new Error("SUPABASE_ANON_KEY must be set");
  if (key.startsWith("eyJ")) {
    // The legacy JWT keys are retired: Supabase has disabled them, so one of them fails at the
    // first auth call with an unhelpful 401. Say so once, loudly, instead.
    console.warn(
      "SUPABASE_ANON_KEY looks like a legacy JWT key. Supabase has retired those; use the " +
        "publishable key (sb_publishable_...) from Project Settings -> API Keys instead.",
    );
  }
  return createClient(supabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * The privileged client. Only for administrative operations that no public client may perform.
 * Never used to answer "who is this request" - identity comes from a verified token instead.
 */
export function adminClient(): SupabaseClient {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY must be set");
  return createClient(supabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } });
}
