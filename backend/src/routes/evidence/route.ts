import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { defaultDeps, handleEvidenceList, handleEvidenceUpload } from "./handler";

export const evidenceRoute = new Hono<AppEnv>();

evidenceRoute.post("/", (c) => handleEvidenceUpload(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
evidenceRoute.get("/", (c) => handleEvidenceList(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
