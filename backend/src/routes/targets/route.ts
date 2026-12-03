import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { defaultDeps, handleDeleteTarget, handlePostTarget } from "./handler";

export const targetsRoute = new Hono<AppEnv>();
targetsRoute.post("/", (c) => handlePostTarget(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
targetsRoute.delete("/:id", (c) => handleDeleteTarget(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
