import { createMiddleware } from "hono/factory";
import { getCookie } from "hono/cookie";
import type { Context } from "hono";
import type { Db } from "../db/client";
import { userIdByAuthId } from "../db/repo";
import { isAllowedOrigin } from "./origins";
import { clearRecoveryCookie, parseRecoveryCookie, readRecoveryTokens, RECOVERY_COOKIE } from "./recovery";
import { refreshSession as defaultRefreshSession } from "./refresh";
import { clearSessionCookies, needsRefresh, readSessionTokens, setSessionCookies } from "./session";
import { AuthUnavailableError, type VerifyToken } from "./verify";

/** Hono context variables set by the /api middleware chain. */
export type AppEnv = {
  Variables: { db: Db; authId: string; authEmail: string | null; userId: number | null };
};
export type RefreshSession = (refreshToken: string) => Promise<{ accessToken: string; refreshToken: string } | null>;

/** Sets `c.var.db` for every /api route. */
export function provideDb(getDb: () => Promise<Db>) {
  return createMiddleware<AppEnv>(async (c, next) => {
    c.set("db", await getDb());
    await next();
  });
}

/**
 * True when a password recovery is in progress and the API must stay locked to it.
 *
 * The cookie is unsigned, so its contents cannot be trusted on their own: a page on the shared
 * registrable domain can set a cookie for the API origin. The gate is therefore only honoured
 * when the recovery cookie carries an access token the key set actually vouches for. A forged or
 * superseded token is discarded instead of locking the user out of their own account.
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
      // The key set is unreachable, which is not the cookie's fault. Keep the gate.
      return true;
    }
    clearRecoveryCookie(c);
    return false;
  }
}

/**
 * Bearer token -> `c.var.authId`. Missing, malformed or rejected token -> 401; key set unreachable -> 503.
 * Identity comes only from this header.
 */
export function requireAuth(getVerify: () => VerifyToken, refreshSession?: RefreshSession, allowedOrigins?: string[]) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const match = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "");
    if (match) {
      const verify = getVerify();
      let authId: string;
      let authEmail: string | null = null;
      try {
        const verified = await verify(match[1]);
        authId = verified.authId;
        authEmail = verified.email ?? null;
      } catch (e) {
        if (e instanceof AuthUnavailableError) {
          console.error("auth key set unavailable");
          return c.json({ error: "auth unavailable" }, 503);
        }
        return c.json({ error: "unauthorized" }, 401);
      }
      c.set("authId", authId);
      c.set("authEmail", authEmail);
      await next();
      return;
    }

    // Cookie session: the browser holds Supabase's own tokens in httpOnly cookies.
    const tokens = readSessionTokens(c);
    if (!tokens) return c.json({ error: "unauthorized" }, 401);

    // A cookie-authenticated request must come from an allowed browser origin. A stolen cookie
    // replayed by a script carries no Origin header and is rejected here.
    if (!isAllowedOrigin(c.req.header("origin"), allowedOrigins)) return c.json({ error: "unauthorized" }, 401);

    // A pending password recovery is isolated from the rest of the API until it is completed.
    if (await recoveryInProgress(c, getVerify)) return c.json({ error: "password reset required" }, 403);

    let accessToken = tokens.accessToken;
    if (needsRefresh(accessToken)) {
      const refreshed = await (refreshSession ?? defaultRefreshSession)(tokens.refreshToken);
      if (!refreshed) {
        clearSessionCookies(c);
        return c.json({ error: "unauthorized" }, 401);
      }
      setSessionCookies(c, refreshed);
      accessToken = refreshed.accessToken;
    }

    const verify = getVerify();
    let authId: string;
    let authEmail: string | null = null;
    try {
      const verified = await verify(accessToken);
      authId = verified.authId;
      authEmail = verified.email ?? null;
    } catch (e) {
      if (e instanceof AuthUnavailableError) {
        console.error("auth key set unavailable");
        return c.json({ error: "auth unavailable" }, 503);
      }
      clearSessionCookies(c);
      return c.json({ error: "unauthorized" }, 401);
    }
    c.set("authId", authId);
    c.set("authEmail", authEmail);
    await next();
  });
}

/**
 * `c.var.authId` -> `c.var.userId` (null when this login has no profile yet).
 *
 * The variable is always set: `null` means "no profile", never `undefined`. Every guard in the
 * codebase is written `userId === null`, and `undefined === null` is false, so an unset variable
 * would slip past the guard and reach a query scoped by `userId: undefined`.
 */
export const resolveUser = createMiddleware<AppEnv>(async (c, next) => {
  const authId = c.var.authId;
  c.set("userId", authId ? await userIdByAuthId(c.var.db, authId) : null);
  await next();
});
