import { Hono } from "hono";
import { handleGetGoals, handlePostGoals } from "./handler";

export const goalsRoute = new Hono();
goalsRoute.get("/", () => handleGetGoals());
goalsRoute.post("/", (c) => handlePostGoals(c.req.raw));
