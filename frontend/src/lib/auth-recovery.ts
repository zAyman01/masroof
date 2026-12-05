import type { CookieOptions } from "@supabase/ssr";

/**
 * httpOnly cookie marking a session created via a password recovery link.
 * Cookie Max-Age spans 7 days while its value holds a 30-minute logical expiry timestamp so
 * an expired recovery window fails closed (redirecting to /auth/signout) instead of silently
 * unlocking the app.
 */
export const RECOVERY_COOKIE = "masroof-recovery";
export const RECOVERY_TTL_MS = 30 * 60 * 1000;
export const RECOVERY_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;

const RECOVERY_ALLOWED_PATHS = new Set([
  "/reset-password",
  "/auth/signout",
  "/lang",
  "/offline",
  "/manifest.webmanifest",
  "/sw.js",
]);

export type RecoveryState = "none" | "active" | "expired";

export function recoveryCookieValue(nowMs = Date.now()): string {
  return String(nowMs + RECOVERY_TTL_MS);
}

export function parseRecoveryCookie(raw: string | undefined, nowMs = Date.now()): RecoveryState {
  if (!raw) return "none";
  if (!/^\d{10,16}$/.test(raw)) return "expired";
  const expiresAt = Number(raw);
  if (!Number.isFinite(expiresAt) || expiresAt <= nowMs) return "expired";
  return "active";
}

export function recoveryCookieOptions(clear = false): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: clear ? 0 : RECOVERY_COOKIE_MAX_AGE,
  };
}

export function isRecoveryAllowedPath(pathname: string): boolean {
  return RECOVERY_ALLOWED_PATHS.has(pathname);
}
