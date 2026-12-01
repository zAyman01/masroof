import { Hono } from "hono";
import { handleGetSettings, handlePostSettings } from "./handler";

export const settingsRoute = new Hono();
settingsRoute.get("/", () => handleGetSettings());
settingsRoute.post("/", (c) => handlePostSettings(c.req.raw));
