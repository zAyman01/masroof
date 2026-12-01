import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { getUser } from "../../db/repo";

export const profileRoute = new Hono<AppEnv>();

profileRoute.get("/", async (c) => {
  const userId = c.var.userId;
  if (userId === null) return c.json({ profile: null });
  try {
    const user = await getUser(c.var.db, userId);
    return c.json({ profile: user });
  } catch (e) {
    console.error("profile read failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not read profile" }, 500);
  }
});
