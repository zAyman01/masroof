import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Context } from "hono";
import { isProduction } from "./env";

/**
 * httpOnly cookie marking a session created via a password recovery link. It carries the recovery
 * session's own tokens plus a logical expiry, so an expired recovery window fails closed instead
 * of silently unlocking the app.
 */
export const RECOVERY_COOKIE = "masroof-recovery";
export const RECOVERY_TTL_MS = 30 * 60 * 1000;
export const RECOVERY_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;

export type RecoveryState = "none" | "active" | "expired";

export type RecoveryTokens = { accessToken: string; refreshToken: string };

function cookieOptions(clear = false) {
  return {
    httpOnly: true,
    // Fail-closed for the same reason as the session cookie: an unset NODE_ENV must not strip
    // `Secure` from the recovery cookie.
    secure: isProduction(),
    sameSite: "Lax" as const,
    path: "/",
    maxAge: clear ? 0 : RECOVERY_COOKIE_MAX_AGE,
  };
}

export function recoveryCookieValue(tokens: RecoveryTokens, nowMs = Date.now()): string {
  const payload = Buffer.from(JSON.stringify(tokens), "utf8").toString("base64url");
  return `${nowMs + RECOVERY_TTL_MS}.${payload}`;
}

export function parseRecoveryCookie(raw: string | undefined, nowMs = Date.now()): RecoveryState {
  if (!raw) return "none";
  const dot = raw.indexOf(".");
  if (dot <= 0) return "expired";
  const stamp = raw.slice(0, dot);
  if (!/^\d{10,16}$/.test(stamp)) return "expired";
  const expiresAt = Number(stamp);
  if (!Number.isFinite(expiresAt) || expiresAt <= nowMs) return "expired";
  return "active";
}

export function readRecoveryTokens(raw: string | undefined): RecoveryTokens | null {
  if (!raw) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw.slice(dot + 1), "base64url").toString("utf8")) as RecoveryTokens;
    if (typeof parsed?.accessToken !== "string" || typeof parsed?.refreshToken !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setRecoveryCookie(c: Context, tokens: RecoveryTokens, nowMs = Date.now()): void {
  setCookie(c, RECOVERY_COOKIE, recoveryCookieValue(tokens, nowMs), cookieOptions(false));
}

export function clearRecoveryCookie(c: Context): void {
  deleteCookie(c, RECOVERY_COOKIE, cookieOptions(true));
}

export function readRecoveryState(c: Context, nowMs = Date.now()): RecoveryState {
  return parseRecoveryCookie(getCookie(c, RECOVERY_COOKIE), nowMs);
}
