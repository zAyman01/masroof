import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { handleGetGoals, handlePostGoals } from "./handler";

export const goalsRoute = new Hono<AppEnv>();
goalsRoute.get("/", () => handleGetGoals());
goalsRoute.post("/", (c) => handlePostGoals(c.req.raw));
