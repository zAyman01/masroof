import { Hono } from "hono";
import { isRealDate } from "../../lib/today";
import { changeIncome, incomePatch, monthlyIncome } from "../../services/monthly-income";
import { isChannelLedgerConflict } from "../../services/channel-ledger";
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
spendingChannelsRoute.get("/income", async c => {
  const { db, userId } = c.var;
  if (userId === null) return c.json({ error: "no profile" }, 409);
  const date = c.req.query("date");
  if (date !== undefined && !isRealDate(date)) return c.json({ error: "invalid date" }, 400);
  return c.json(await monthlyIncome(db, userId, date));
});

spendingChannelsRoute.patch("/income", async c => {
  const { db, userId } = c.var;
  if (userId === null) return c.json({ error: "no profile" }, 409);
  try {
    const patch = incomePatch.safeParse(await c.req.json());
    if (!patch.success) return c.json({ error: "invalid income change" }, 400);
    return c.json(await changeIncome(db, userId, patch.data));
  } catch (error) {
    if (error instanceof SyntaxError) return c.json({ error: "invalid JSON" }, 400);
    if (!isChannelLedgerConflict(error)) throw error;
    const conflict = error.details.conflicts?.[0];
    const channel = conflict && await db.findSpendingChannel(userId, conflict.channelId);
    return c.json({ error: error.message, channel: channel?.kindName, shortfall: conflict?.shortfall }, 409);
  }
});
spendingChannelsRoute.get("/", (c) => handleListSpendingChannels(c.var.userId, c.var.db, c.req.query("includeArchived") === "true"));
spendingChannelsRoute.get("/cycle", (c) => handleChannelCycle(c.var.userId, c.var.db, c.req.query("date")));
spendingChannelsRoute.get("/overview", (c) => handleChannelOverview(c.var.userId, c.var.db, c.req.query("date")));
spendingChannelsRoute.get("/recoverable-income", (c) => handleListRecoverableIncome(c.var.userId, c.var.db, c.req.query("date")));
spendingChannelsRoute.post("/recover-income", (c) => handleRecoverIncomeReceivingChannel(c.req.raw, c.var.userId, c.var.db));
spendingChannelsRoute.put("/", (c) => handleReplaceSpendingChannels(c.req.raw, c.var.userId, c.var.db));
spendingChannelsRoute.patch("/:id", (c) => handleRenameSpendingChannel(c.req.raw, c.req.param("id"), c.var.userId, c.var.db));
spendingChannelsRoute.post("/setup", (c) => handleSaveChannelSetup(c.req.raw, c.var.userId, c.var.db));
