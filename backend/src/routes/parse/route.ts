import { Hono } from "hono";
import { handleParse } from "./handler";

export const parseRoute = new Hono();
parseRoute.post("/", (c) => handleParse(c.req.raw));
