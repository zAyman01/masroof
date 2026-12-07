import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import {
  handleConfirmRecurringChannelSplit,
  handleDeleteRecurringChannelSplit,
  handleListRecurringChannelSplits,
  handleRecurringChannelSplitProposal,
  handleSaveRecurringChannelSplit,
} from "./handler";

export const recurringChannelSplitsRoute = new Hono<AppEnv>();
recurringChannelSplitsRoute.get("/", (c) => handleListRecurringChannelSplits(c.var.userId, c.var.db));
recurringChannelSplitsRoute.put("/", (c) => handleSaveRecurringChannelSplit(c.req.raw, c.var.userId, c.var.db));
recurringChannelSplitsRoute.delete("/:sourceChannelId", (c) => handleDeleteRecurringChannelSplit(c.req.param("sourceChannelId"), c.var.userId, c.var.db));
recurringChannelSplitsRoute.get("/:sourceChannelId/proposal", (c) =>
  handleRecurringChannelSplitProposal(c.req.param("sourceChannelId"), c.req.query("payCycle"), c.var.userId, c.var.db),
);
recurringChannelSplitsRoute.post("/:sourceChannelId/confirm", (c) => handleConfirmRecurringChannelSplit(c.req.raw, c.req.param("sourceChannelId"), c.var.userId, c.var.db));
