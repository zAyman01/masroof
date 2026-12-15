import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { defaultDeps, handleContributeGoal, handleDeleteGoal, handleGetGoals, handlePatchGoal, handlePostGoals } from "./handler";

export const goalsRoute = new Hono<AppEnv>();
goalsRoute.get("/", (c) => handleGetGoals(c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
goalsRoute.post("/", (c) => handlePostGoals(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
goalsRoute.post("/:id/contribute", (c) => handleContributeGoal(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
goalsRoute.patch("/:id", (c) => handlePatchGoal(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
goalsRoute.delete("/:id", (c) => handleDeleteGoal(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
