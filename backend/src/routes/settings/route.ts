import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { handleGetSettings, handlePostSettings } from "./handler";

export const settingsRoute = new Hono<AppEnv>();
settingsRoute.get("/", () => handleGetSettings());
settingsRoute.post("/", (c) => handlePostSettings(c.req.raw));
