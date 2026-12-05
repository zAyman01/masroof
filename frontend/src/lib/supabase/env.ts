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

/**
 * Canonical origin used for auth email redirect URLs and root link forwards.
 * Requires APP_ORIGIN (or NEXT_PUBLIC_APP_URL / VERCEL_PROJECT_PRODUCTION_URL) in production;
 * defaults to http://localhost:3000 in development/test.
 */
export function appOrigin(): string {
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const raw =
    process.env.APP_ORIGIN?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (vercelProd ? `https://${vercelProd}` : "");

  if (!raw) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("APP_ORIGIN must be set in production");
    }
    return "http://localhost:3000";
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("APP_ORIGIN must be a valid http(s) URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("APP_ORIGIN must use http or https");
  }
  return parsed.origin;
}
