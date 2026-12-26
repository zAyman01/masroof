import { Hono } from "hono";
import { memorySettingsRoute } from "./memory-route";
import type { AppEnv } from "../../auth/middleware";
import {
  defaultDeps,
  handleDeleteFixedItem,
  handleGetSettings,
  handlePatchLanguage,
  handlePatchProfile,
  handlePostFixedItem,
  handlePostSettings,
} from "./handler";

export const settingsRoute = new Hono<AppEnv>();
settingsRoute.route("/memory", memorySettingsRoute);
settingsRoute.get("/", (c) => handleGetSettings(c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
settingsRoute.post("/", (c) =>
  handlePostSettings(c.req.raw, { authAccountId: c.var.authAccountId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
settingsRoute.patch("/language", (c) =>
  handlePatchLanguage(c.req.raw, { authAccountId: c.var.authAccountId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
settingsRoute.post("/fixed-items", (c) =>
  handlePostFixedItem(c.req.raw, { authAccountId: c.var.authAccountId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
settingsRoute.delete("/fixed-items/:id", (c) =>
  handleDeleteFixedItem(c.req.param("id"), { authAccountId: c.var.authAccountId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
settingsRoute.patch("/profile", (c) =>
  handlePatchProfile(c.req.raw, { authAccountId: c.var.authAccountId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
