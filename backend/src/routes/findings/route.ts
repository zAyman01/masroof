import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { handleFindings } from "./handler";

export const findingsRoute = new Hono<AppEnv>();
findingsRoute.post("/", (c) => handleFindings(c.req.raw));
