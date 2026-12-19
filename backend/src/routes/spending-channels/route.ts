import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import {
  handleChannelCycle,
  handleChannelOverview,
  handleListRecoverableIncome,
  handleListSpendingChannels,
  handleRecoverIncomeReceivingChannel,
  handleRenameSpendingChannel,
  handleReplaceSpendingChannels,
  handleSaveChannelSetup,
} from "./handler";

export const spendingChannelsRoute = new Hono<AppEnv>();
spendingChannelsRoute.get("/", (c) => handleListSpendingChannels(c.var.userId, c.var.db, c.req.query("includeArchived") === "true"));
spendingChannelsRoute.get("/cycle", (c) => handleChannelCycle(c.var.userId, c.var.db, c.req.query("date")));
spendingChannelsRoute.get("/overview", (c) => handleChannelOverview(c.var.userId, c.var.db, c.req.query("date")));
spendingChannelsRoute.get("/recoverable-income", (c) => handleListRecoverableIncome(c.var.userId, c.var.db, c.req.query("date")));
spendingChannelsRoute.post("/recover-income", (c) => handleRecoverIncomeReceivingChannel(c.req.raw, c.var.userId, c.var.db));
spendingChannelsRoute.put("/", (c) => handleReplaceSpendingChannels(c.req.raw, c.var.userId, c.var.db));
spendingChannelsRoute.patch("/:id", (c) => handleRenameSpendingChannel(c.req.raw, c.req.param("id"), c.var.userId, c.var.db));
spendingChannelsRoute.post("/setup", (c) => handleSaveChannelSetup(c.req.raw, c.var.userId, c.var.db));
