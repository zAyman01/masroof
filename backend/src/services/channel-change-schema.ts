import { z } from "zod";
import { isRealDate } from "../lib/today";

const id = z.number().int().positive().max(2147483647);
const amount = z.number().int().positive().max(2147483647);
const date = z.string().refine(isRealDate);
const name = z.string().trim().min(1).max(60);
const note = z.string().trim().max(200);
const destination = z.strictObject({
  channelId: id, shareBasisPoints: z.number().int().positive().max(10000).optional(), flatAmount: amount.optional(),
});
const split = z.strictObject({
  sourceChannelId: id, mode: z.enum(["percentage", "flat_amount"]), destinations: z.array(destination).min(1).max(50),
});
const setup = z.strictObject({
  kindNames: z.array(name).max(50), incomeReceivingChannelKindName: name.nullable(),
  incomeSplit: z.strictObject({ mode: z.enum(["percentage", "flat_amount"]),
    destinations: z.array(z.strictObject({ kindName: name, shareBasisPoints: z.number().int().positive().max(10000).optional(),
      flatAmount: amount.optional() })).min(1).max(50) }).nullable(),
});
const patch = z.strictObject({
  date: date.optional(), amount: amount.optional(), fromChannelId: id.optional(), toChannelId: id.optional(),
  note: note.optional(), expectedRevision: id.optional(),
}).refine((value) => Object.keys(value).length > 0);

export const channelChangeInputSchema = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("transfer"), date, amount, fromChannelId: id, toChannelId: id, note: note.optional() }),
  z.strictObject({ operation: z.literal("edit_transfer"), id, patch }),
  z.strictObject({ operation: z.literal("delete_transfer"), id }),
  z.strictObject({ operation: z.literal("restore_transfer"), id }),
  z.strictObject({ operation: z.literal("rename"), id, kindName: name }),
  z.strictObject({ operation: z.literal("replace"), kindNames: z.array(name).max(50) }),
  z.strictObject({ operation: z.literal("setup"), input: setup }),
  z.strictObject({ operation: z.literal("save_split"), input: split }),
  z.strictObject({ operation: z.literal("delete_split"), sourceChannelId: id }),
]);

const balances = z.strictObject({
  channels: z.array(z.strictObject({ name: z.string(), archived: z.boolean(), remaining: z.number().int().safe() })),
  incomeReceivingChannel: z.string().nullable(),
  splits: z.array(z.strictObject({ source: z.string().nullable(), sourceChannelId: id, mode: z.enum(["percentage", "flat_amount"]),
    destinations: z.array(z.strictObject({ name: z.string().nullable(), channelId: id, shareBasisPoints: z.number().int().positive().max(10000).optional(),
      flatAmount: amount.optional() })),
    allocation: z.strictObject({ sourceIncome: z.number().int().safe().nonnegative(), sourceRetained: z.number().int().safe(),
      destinations: z.array(z.strictObject({ name: z.string().nullable(), requested: z.number().int().safe().nonnegative(),
        applied: z.number().int().safe().nonnegative() })) }).optional() })),
});
const transfer = z.strictObject({ date, amount, from: z.string(), to: z.string(), note: z.string().max(200), revision: id });
export const channelChangePreviewSchema = z.strictObject({
  date, before: balances, after: balances, transferBefore: transfer.nullable(), transferAfter: transfer.nullable(),
  otherCycles: z.array(z.strictObject({ date, before: balances, after: balances })),
});
