import type { CookieOptions } from "@supabase/ssr";

/** Supabase project URL and publishable (anon) key, shared by the server client and the proxy. */
export function supabaseEnv(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set");
  return { url, key };
}

/** Session cookies are httpOnly: only server code (proxy, Server Actions, route handlers) touches auth. */
export const SESSION_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
};
