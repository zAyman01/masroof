import { anonClient } from "./supabase";
import type { SessionTokens } from "./session";

/**
 * Exchanges a refresh token for a fresh token pair. Supabase rotates refresh tokens, so the new
 * one must replace the old one in the session cookies.
 */
export async function refreshSession(refreshToken: string): Promise<SessionTokens | null> {
  try {
    const { data, error } = await anonClient().auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session) return null;
    const session = data.session;
    if (!session.access_token || !session.refresh_token) return null;
    return { accessToken: session.access_token, refreshToken: session.refresh_token };
  } catch (e) {
    console.error("session refresh failed:", e instanceof Error ? e.name : typeof e);
    return null;
  }
}
