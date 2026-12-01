import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { getDb } from "../../db/client";
import { getUser } from "../../db/repo";
import { currentUserId, NoProfileError } from "../../lib/session";

export const profileRoute = new Hono<AppEnv>();

profileRoute.get("/", async (c) => {
  try {
    const db = await getDb();
    const userId = await currentUserId(db);
    const user = await getUser(db, userId);
    return c.json({ profile: user });
  } catch (e) {
    if (e instanceof NoProfileError) return c.json({ profile: null });
    console.error("profile read failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not read profile" }, 500);
  }
});
