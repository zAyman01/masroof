import { createMiddleware } from "hono/factory";
import { getCookie } from "hono/cookie";
import type { Context } from "hono";
import type { Db } from "../db/client";
import { userIdByAuthAccountId } from "../db/repo";
import { isAllowedOrigin } from "./origins";
import { extractClientIp } from "./rate-limit";
import { clearRecoveryCookie, parseRecoveryCookie, readRecoveryTokens, RECOVERY_COOKIE } from "./recovery";
import { clearSessionCookies, needsRefresh, readSessionTokens, setSessionCookies, type SessionTokens } from "./session";
import { rotateSession, sessionByRefreshToken } from "./sessions";
import { hashToken } from "./tokens";
import { AuthUnavailableError, type VerifyToken } from "./verify";

/** Hono context variables set by the /api middleware chain. */
export type AppEnv = {
  Variables: {
    db: Db;
    authAccountId: string;
    authEmail: string | null;
    authSessionId: string | null;
    userId: number | null;
  };
};
export type RefreshSession = (refreshToken: string) => Promise<SessionTokens | null>;

/** Sets `c.var.db` for every /api route. */
export function provideDb(getDb: () => Promise<Db>) {
  return createMiddleware<AppEnv>(async (c, next) => {
    c.set("db", await getDb());
    await next();
  });
}

function clientIp(c: Context): string {
  return extractClientIp({ get: (name: string) => c.req.header(name) ?? null });
}

/**
 * True when a password recovery is in progress and the API must stay locked to it.
 *
 * The cookie is unsigned, so its contents cannot be trusted on their own: a page on the shared
 * registrable domain can set a cookie for the API origin. The gate is therefore only honoured
 * when the recovery cookie carries an access token our verifier vouches for - or, when that
 * 15-minute token has expired inside the 30-minute recovery window, a refresh token whose
 * session row is still live. A forged or superseded token is discarded instead of locking the
 * user out of their own account.
 *
 * An expired recovery window also stops gating: the user starts a new recovery rather than
 * staying locked until the cookie's own seven-day max-age runs out.
 */
async function recoveryInProgress(c: Context<AppEnv>, getVerify: () => VerifyToken): Promise<boolean> {
  const raw = getCookie(c, RECOVERY_COOKIE);
  const state = parseRecoveryCookie(raw);
  if (state === "none") return false;
  if (state === "expired") {
    clearRecoveryCookie(c);
    return false;
  }
  const tokens = readRecoveryTokens(raw);
  if (!tokens) {
    clearRecoveryCookie(c);
    return false;
  }
  try {
    await getVerify()(tokens.accessToken);
    return true;
  } catch (e) {
    if (e instanceof AuthUnavailableError) {
      // The verifier is unreachable, which is not the cookie's fault. Keep the gate.
      return true;
    }
    try {
      // The access token lives 15 minutes and the recovery window 30, so the last half of the
      // window always presents an expired access token. The live refresh row still proves the
      // recovery session; keep the gate instead of unlocking the account.
      if (await sessionByRefreshToken(c.var.db, tokens.refreshToken)) return true;
    } catch {
      // The database is unavailable. Keep the gate: fail closed for the account's data.
      return true;
    }
    clearRecoveryCookie(c);
    return false;
  }
}

/**
 * Bearer token -> `c.var.authAccountId`. Missing, malformed or rejected token -> 401;
 * auth infrastructure unreachable -> 503. Identity comes only from this header.
 */
export function requireAuth(getVerify: () => VerifyToken, refreshSession?: RefreshSession, allowedOrigins?: string[]) {
  // Parallel page requests present the same cookie. Share only the in-flight rotation so a
  // later replay still reaches the database and revokes the family.
  const rotations = new Map<string, Promise<SessionTokens | null>>();
  function refreshOnce(c: Context<AppEnv>, refreshToken: string) {
    const key = hashToken(refreshToken);
    const pending = rotations.get(key);
    if (pending) return pending;
    const rotation = refreshSession
      ? refreshSession(refreshToken)
      : rotateSession(c.var.db, refreshToken, { userAgent: c.req.header("user-agent"), ip: clientIp(c) });
    const shared = rotation.finally(() => rotations.delete(key));
    rotations.set(key, shared);
    return shared;
  }

  return createMiddleware<AppEnv>(async (c, next) => {
    const match = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "");
    if (match) {
      const verify = getVerify();
      let authAccountId: string;
      let authEmail: string | null = null;
      let authSessionId: string | null = null;
      try {
        const verified = await verify(match[1]);
        authAccountId = verified.authAccountId;
        authEmail = verified.email ?? null;
        authSessionId = verified.sessionId ?? null;
      } catch (e) {
        if (e instanceof AuthUnavailableError) {
          console.error("auth verifier unavailable");
          return c.json({ error: "auth unavailable" }, 503);
        }
        return c.json({ error: "unauthorized" }, 401);
      }
      c.set("authAccountId", authAccountId);
      c.set("authEmail", authEmail);
      c.set("authSessionId", authSessionId);
      await next();
      return;
    }

    // Cookie session: the browser holds our own tokens in httpOnly cookies.
    const tokens = readSessionTokens(c);
    if (!tokens) return c.json({ error: "unauthorized" }, 401);

    // A cookie-authenticated request must come from an allowed browser origin. A stolen cookie
    // replayed by a script carries no Origin header and is rejected here.
    if (!isAllowedOrigin(c.req.header("origin"), allowedOrigins)) return c.json({ error: "unauthorized" }, 401);

    // A pending password recovery is isolated from the rest of the API until it is completed.
    if (await recoveryInProgress(c, getVerify)) return c.json({ error: "password reset required" }, 403);

    let accessToken = tokens.accessToken;
    if (!accessToken || needsRefresh(accessToken)) {
      let refreshed: SessionTokens | null;
      try {
        refreshed = await refreshOnce(c, tokens.refreshToken);
      } catch (e) {
        console.error("session refresh failed", e instanceof Error ? e.name : typeof e);
        return c.json({ error: "auth unavailable" }, 503);
      }
      if (!refreshed) {
        clearSessionCookies(c);
        return c.json({ error: "unauthorized" }, 401);
      }
      setSessionCookies(c, refreshed);
      accessToken = refreshed.accessToken;
    }

    const verify = getVerify();
    let authAccountId: string;
    let authEmail: string | null = null;
    let authSessionId: string | null = null;
    try {
      const verified = await verify(accessToken);
      authAccountId = verified.authAccountId;
      authEmail = verified.email ?? null;
      authSessionId = verified.sessionId ?? null;
    } catch (e) {
      if (e instanceof AuthUnavailableError) {
        console.error("auth verifier unavailable");
        return c.json({ error: "auth unavailable" }, 503);
      }
      clearSessionCookies(c);
      return c.json({ error: "unauthorized" }, 401);
    }
    c.set("authAccountId", authAccountId);
    c.set("authEmail", authEmail);
    c.set("authSessionId", authSessionId);
    await next();
  });
}

/**
 * `c.var.authAccountId` -> `c.var.userId` (null when this login has no profile yet).
 *
 * The variable is always set: `null` means "no profile", never `undefined`. Every guard in the
 * codebase is written `userId === null`, and `undefined === null` is false, so an unset variable
 * would slip past the guard and reach a query scoped by `userId: undefined`.
 */
export const resolveUser = createMiddleware<AppEnv>(async (c, next) => {
  const authAccountId = c.var.authAccountId;
  c.set("userId", authAccountId ? await userIdByAuthAccountId(c.var.db, authAccountId) : null);
  await next();
});
