import { Hono } from "hono";
import { handleAgent } from "./handler";

export const agentRoute = new Hono();
agentRoute.post("/", (c) => handleAgent(c.req.raw));
