import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Context } from "hono";
import { REFRESH_TOKEN_TTL_SEC } from "./sessions";
import { isProduction } from "./env";

/**
 * Session cookies: the browser holds our own access JWT and the opaque refresh token in two
 * httpOnly cookies, host-only on the API origin. The access JWT is short-lived, and the
 * middleware rotates both cookies when it is about to expire.
 */
export const SESSION_COOKIE = "masroof-session";
export const REFRESH_COOKIE = "masroof-refresh";

/** Refresh a minute early so a request never races expiry. */
const REFRESH_MARGIN_MS = 60_000;
// The access cookie outlives its 15-minute token on purpose: the refresh flow needs the
// (possibly expired) token present to decide to rotate, so expiring the cookie first would
// sign an idle user out instead of refreshing them.
const ACCESS_COOKIE_MAX_AGE = 60 * 60;
const REFRESH_COOKIE_MAX_AGE = REFRESH_TOKEN_TTL_SEC;

export type SessionTokens = { accessToken: string; refreshToken: string };

function cookieOptions() {
  return {
    httpOnly: true,
    // Fail-closed. The old `NODE_ENV === "production"` test issued the session cookie without
    // `Secure` whenever NODE_ENV was unset - the state a hosting platform leaves a service in -
    // which let the session travel over plain HTTP.
    secure: isProduction(),
    sameSite: "Lax" as const,
    path: "/",
  };
}

export function setSessionCookies(c: Context, tokens: SessionTokens): void {
  setCookie(c, SESSION_COOKIE, tokens.accessToken, { ...cookieOptions(), maxAge: ACCESS_COOKIE_MAX_AGE });
  setCookie(c, REFRESH_COOKIE, tokens.refreshToken, { ...cookieOptions(), maxAge: REFRESH_COOKIE_MAX_AGE });
}

export function clearSessionCookies(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, cookieOptions());
  deleteCookie(c, REFRESH_COOKIE, cookieOptions());
}

export function readSessionTokens(c: Context): SessionTokens | null {
  const accessToken = getCookie(c, SESSION_COOKIE);
  const refreshToken = getCookie(c, REFRESH_COOKIE);
  if (!accessToken || !refreshToken) return null;
  return { accessToken, refreshToken };
}

/** Reads the `exp` claim of a JWT without verifying it; verification happens elsewhere. */
export function readJwtExpiry(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1] ?? "", "base64url").toString("utf8")) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

/** True when the access token is expired, unreadable, or about to expire. */
export function needsRefresh(accessToken: string, nowMs = Date.now()): boolean {
  const exp = readJwtExpiry(accessToken);
  if (exp === null) return true;
  return exp * 1000 - nowMs <= REFRESH_MARGIN_MS;
}
