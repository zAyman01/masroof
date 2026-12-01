import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { handleParse } from "./handler";

export const parseRoute = new Hono<AppEnv>();
parseRoute.post("/", (c) => handleParse(c.req.raw));
