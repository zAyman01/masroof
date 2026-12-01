import { createMiddleware } from "hono/factory";
import type { Db } from "../db/client";
import { userIdByAuthId } from "../db/repo";
import { AuthUnavailableError, type VerifyToken } from "./verify";

/** Hono context variables set by the /api middleware chain. */
export type AppEnv = { Variables: { db: Db; authId: string; userId: number | null } };

/** Sets `c.var.db` for every /api route. */
export function provideDb(getDb: () => Promise<Db>) {
  return createMiddleware<AppEnv>(async (c, next) => {
    c.set("db", await getDb());
    await next();
  });
}

/**
 * Bearer token → `c.var.authId`. Missing, malformed or rejected token → 401; key set unreachable → 503.
 * Identity comes only from this header.
 */
export function requireAuth(getVerify: () => VerifyToken) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const match = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "");
    if (!match) return c.json({ error: "unauthorized" }, 401);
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
  });
}

/** `c.var.authId` → `c.var.userId` (null when this login has no profile yet). */
export const resolveUser = createMiddleware<AppEnv>(async (c, next) => {
  c.set("userId", await userIdByAuthId(c.var.db, c.var.authId));
  await next();
});
