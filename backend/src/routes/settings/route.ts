import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { defaultDeps, handleGetSettings, handlePatchLanguage, handlePostSettings } from "./handler";

export const settingsRoute = new Hono<AppEnv>();
settingsRoute.get("/", (c) => handleGetSettings(c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
settingsRoute.post("/", (c) =>
  handlePostSettings(c.req.raw, { authId: c.var.authId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
settingsRoute.patch("/language", (c) =>
  handlePatchLanguage(c.req.raw, { authId: c.var.authId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
