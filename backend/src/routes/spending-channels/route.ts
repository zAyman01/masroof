import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { handleChannelCycle, handleListSpendingChannels, handleReplaceSpendingChannels } from "./handler";

export const spendingChannelsRoute = new Hono<AppEnv>();
spendingChannelsRoute.get("/", (c) => handleListSpendingChannels(c.var.userId, c.var.db, c.req.query("includeArchived") === "true"));
spendingChannelsRoute.get("/cycle", (c) => handleChannelCycle(c.var.userId, c.var.db, c.req.query("date")));
spendingChannelsRoute.put("/", (c) => handleReplaceSpendingChannels(c.req.raw, c.var.userId, c.var.db));
