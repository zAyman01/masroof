import { createMiddleware } from "hono/factory";
import type { Db } from "../db/client";
import { userIdByAuthId } from "../db/repo";
import { isAllowedOrigin } from "./origins";
import { readRecoveryState } from "./recovery";
import { refreshSession as defaultRefreshSession } from "./refresh";
import { clearSessionCookies, needsRefresh, readSessionTokens, setSessionCookies } from "./session";
import { AuthUnavailableError, type VerifyToken } from "./verify";

/** Hono context variables set by the /api middleware chain. */
export type AppEnv = { Variables: { db: Db; authId: string; userId: number | null } };

export type RefreshSession = (refreshToken: string) => Promise<{ accessToken: string; refreshToken: string } | null>;

/** Sets `c.var.db` for every /api route. */
export function provideDb(getDb: () => Promise<Db>) {
  return createMiddleware<AppEnv>(async (c, next) => {
    c.set("db", await getDb());
    await next();
  });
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
      try {
        ({ authId } = await verify(match[1]));
      } catch (e) {
        if (e instanceof AuthUnavailableError) {
          console.error("auth key set unavailable");
          return c.json({ error: "auth unavailable" }, 503);
        }
        return c.json({ error: "unauthorized" }, 401);
      }
      c.set("authId", authId);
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
    if (readRecoveryState(c) !== "none") return c.json({ error: "password reset required" }, 403);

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
    try {
      ({ authId } = await verify(accessToken));
    } catch (e) {
      if (e instanceof AuthUnavailableError) {
        console.error("auth key set unavailable");
        return c.json({ error: "auth unavailable" }, 503);
      }
      clearSessionCookies(c);
      return c.json({ error: "unauthorized" }, 401);
    }
    c.set("authId", authId);
    await next();
  });
}

/** `c.var.authId` -> `c.var.userId` (null when this login has no profile yet). */
export const resolveUser = createMiddleware<AppEnv>(async (c, next) => {
  c.set("userId", await userIdByAuthId(c.var.db, c.var.authId));
  await next();
});
