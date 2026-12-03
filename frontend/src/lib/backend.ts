import { cache } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const BACKEND_ORIGIN = process.env.BACKEND_ORIGIN ?? "http://127.0.0.1:3001";

export class BackendError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "BackendError";
    this.status = status;
  }
}

export type GetToken = () => Promise<string | null>;

/** The signed-in user's Supabase access token, or null. Cached per SSR request so multiple layouts/pages share it. */
export const defaultGetToken = cache(async (): Promise<string | null> => {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
});

/**
 * Server-side call to the backend with the session's Bearer token.
 * 401 (session the backend rejects) signs out and lands on /login; other errors, including the
 * backend being unreachable (503), throw `BackendError`.
 */
export async function backendFetch<T>(path: string, init?: RequestInit, getToken: GetToken = defaultGetToken): Promise<T> {
  const token = await getToken();
  let res: Response;
  try {
    res = await fetch(`${BACKEND_ORIGIN}${path}`, {
      ...init,
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    // Network failure (backend not running, connection refused): a typed 503, not a bare "fetch failed".
    throw new BackendError(503, "backend unreachable");
  }
  // Signs out first: the proxy would bounce a still-valid Supabase session from /login back to /.
  if (res.status === 401) redirect("/auth/signout");
  if (!res.ok) {
    let message = `backend ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {}
    throw new BackendError(res.status, message);
  }
  return (await res.json()) as T;
}

/** The user's profile; null before setup or when nobody is signed in (e.g. on /login). */
export async function getProfile(getToken: GetToken = defaultGetToken) {
  const token = await getToken();
  if (!token) return null;
  const data = await backendFetch<{ profile: { id: number; name: string; language: "ar" | "en"; salary: number; payDay: number } | null }>(
    "/api/profile",
    undefined,
    async () => token,
  );
  return data.profile;
}
