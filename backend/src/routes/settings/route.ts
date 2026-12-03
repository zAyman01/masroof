import { Hono } from "hono";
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
settingsRoute.get("/", (c) => handleGetSettings(c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
settingsRoute.post("/", (c) =>
  handlePostSettings(c.req.raw, { authId: c.var.authId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
settingsRoute.patch("/language", (c) =>
  handlePatchLanguage(c.req.raw, { authId: c.var.authId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
settingsRoute.post("/fixed-items", (c) =>
  handlePostFixedItem(c.req.raw, { authId: c.var.authId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
settingsRoute.delete("/fixed-items/:id", (c) =>
  handleDeleteFixedItem(c.req.param("id"), { authId: c.var.authId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
settingsRoute.patch("/profile", (c) =>
  handlePatchProfile(c.req.raw, { authId: c.var.authId, userId: c.var.userId }, { ...defaultDeps, getDb: () => c.var.db }),
);
