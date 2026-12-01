import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { defaultDeps, handleAgent } from "./handler";

export const agentRoute = new Hono<AppEnv>();
agentRoute.post("/", (c) => handleAgent(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
