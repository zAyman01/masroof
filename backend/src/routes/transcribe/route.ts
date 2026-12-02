import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { defaultDeps, handleTranscribe } from "./handler";

export const transcribeRoute = new Hono<AppEnv>();

transcribeRoute.post("/", (c) => handleTranscribe(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
