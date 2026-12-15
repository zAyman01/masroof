import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import {
  handleDeleteRecurringChannelSplit,
  handleListRecurringChannelSplits,
  handleSaveRecurringChannelSplit,
} from "./handler";

/**
 * The Income Split definition. Proposals and per-cycle confirmation are retired: the allocation is
 * derived automatically and snapshotted per cycle, so only the rule itself is read or written here.
 */
export const recurringChannelSplitsRoute = new Hono<AppEnv>();
recurringChannelSplitsRoute.get("/", (c) => handleListRecurringChannelSplits(c.var.userId, c.var.db));
recurringChannelSplitsRoute.put("/", (c) => handleSaveRecurringChannelSplit(c.req.raw, c.var.userId, c.var.db));
recurringChannelSplitsRoute.delete("/:sourceChannelId", (c) => handleDeleteRecurringChannelSplit(c.req.param("sourceChannelId"), c.var.userId, c.var.db));
