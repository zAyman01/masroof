import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { defaultDeps, handleGetGoals, handlePostGoals } from "./handler";

export const goalsRoute = new Hono<AppEnv>();
goalsRoute.get("/", (c) => handleGetGoals(c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
goalsRoute.post("/", (c) => handlePostGoals(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
