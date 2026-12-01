import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { defaultDeps, handleGetSettings, handlePostSettings } from "./handler";

export const settingsRoute = new Hono<AppEnv>();
settingsRoute.get("/", (c) => handleGetSettings(c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
settingsRoute.post("/", (c) =>
  handlePostSettings(c.req.raw, { authId: c.var.authId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
