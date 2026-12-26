import { toPiasters } from "@masroof/domain/money";
import { channelChangeInputSchema } from "../services/channel-change-schema";
import { channelChangeToken, previewChannelChange } from "../services/channel-change";
import { isChannelLedgerConflict, isChannelTransferValidationError } from "../services/channel-ledger";
import type { AgentTool } from "./tools";

const integer = { type: "integer" };
const string = { type: "string" };
const amount = { type: "number", description: "Amount in EGP." };
const transferFields = { date: string, amount, fromChannelId: integer, toChannelId: integer, note: string };
const destination = { type: "object", properties: {
  channelId: integer, kindName: string, shareBasisPoints: integer, flatAmount: amount,
} };
const destinations = { type: "array", items: destination };
const split = { type: "object", properties: { sourceChannelId: integer,
  mode: { type: "string", enum: ["percentage", "flat_amount"] }, destinations } };
const setup = { type: "object", properties: {
  kindNames: { type: "array", items: string }, incomeReceivingChannelKindName: string,
  incomeSplit: { type: "object", properties: { mode: { type: "string", enum: ["percentage", "flat_amount"] }, destinations } },
} };

function normalizeToolInput(value: unknown, restore?: (text: string) => string): unknown {
  if (Array.isArray(value)) return value.map((item) => normalizeToolInput(item, restore));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if ((key === "amount" || key === "flatAmount") && item != null) return [key, toPiasters(item as number | string)];
    if (["note", "kindName", "incomeReceivingChannelKindName"].includes(key) && typeof item === "string") {
      return [key, restore?.(item) ?? item];
    }
    if (key === "kindNames" && Array.isArray(item)) {
      return [key, item.map((name) => typeof name === "string" ? (restore?.(name) ?? name) : name)];
    }
    return [key, normalizeToolInput(item, restore)];
  }));
}

export const channelChangeTools: readonly AgentTool[] = [{
  name: "propose_spending_channel_change",
  description: "Preview a spending Channel change for confirmation. Read channels, transfers or recurring splits first. Transfer requires date, amount in EGP, fromChannelId and toChannelId. Edit requires id and patch. Rename requires id and kindName. Replace requires kindNames. Setup and save_split require input. Delete or restore transfer requires id; delete_split requires sourceChannelId. Percentage shares use basis points.",
  schema: channelChangeInputSchema,
  parameters: { type: "object", properties: {
    operation: { type: "string", enum: ["transfer", "edit_transfer", "delete_transfer", "restore_transfer", "rename", "replace", "setup", "save_split", "delete_split"] },
    ...transferFields, id: integer, kindName: string, sourceChannelId: integer,
    kindNames: { type: "array", items: string },
    patch: { type: "object", properties: { ...transferFields, expectedRevision: integer } },
    input: { type: "object", properties: { ...setup.properties, ...split.properties } },
  }, required: ["operation"] },
  async run(ctx, args) {
    let converted: unknown;
    try { converted = normalizeToolInput(args, ctx.restore); }
    catch { return { error: "Invalid EGP amount.", evidenceIds: [] }; }
    const parsed = channelChangeInputSchema.safeParse(converted);
    if (!parsed.success) return { error: "Invalid channel change.", evidenceIds: [] };
    try {
      const preview = await previewChannelChange(ctx.db, ctx.userId, parsed.data, ctx.today);
      ctx.onAction?.({ kind: "change_spending_channels", input: parsed.data, preview,
        previewToken: channelChangeToken(ctx.userId, parsed.data, preview) });
      return { proposed: true, operation: parsed.data.operation, date: preview.date, evidenceIds: [] };
    } catch (error) {
      if (isChannelLedgerConflict(error) || isChannelTransferValidationError(error)) return { error: error.message, evidenceIds: [] };
      throw error;
    }
  },
}];
