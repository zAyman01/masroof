import { Hono } from "hono";
import { handleFindings } from "./handler";

export const findingsRoute = new Hono();
findingsRoute.post("/", (c) => handleFindings(c.req.raw));
