import { z } from "zod";
import { addDays, cycleFor } from "@masroof/domain/cycle";
import type { Cycle } from "@masroof/domain/types";
import type { Db, User } from "./types";

const day = z.number().int().min(1).max(31);
const amount = z.number().int().nonnegative().max(2_147_483_647);
const date = z.iso.date();
const transition = z.object({ start: date, until: date, previousDay: day });
export const incomeChange = z.strictObject({
  salary: amount.optional(),
  channelId: z.number().int().positive().max(2_147_483_647).optional(),
  payDay: day.optional(),
});
export const incomePlanSchema = z.object({
  pending: incomeChange.extend({ from: date, start: date }).optional(),
  history: z.array(transition).optional(),
  delayed: z.record(date, amount).optional(),
});
export type IncomePlan = z.infer<typeof incomePlanSchema>;

function transitionCycle(start: string, until: string): Cycle {
  const lengthDays = (Date.parse(until) - Date.parse(start)) / 86_400_000;
  return { start, end: addDays(until, -1), lengthDays };
}

export function userCycle(date: string, user: User): Cycle {
  const { pending, history = [] } = user.incomePlan ?? {};
  if (pending && date >= pending.start) {
    if (date >= pending.from) return cycleFor(date, pending.payDay ?? user.payDay);
    return transitionCycle(pending.start, pending.from);
  }
  // Walk earlier schedules backwards so a payday edit cannot regroup a completed cycle.
  let day = user.payDay;
  for (const previous of [...history].reverse()) {
    if (date >= previous.until) break;
    if (date >= previous.start) return transitionCycle(previous.start, previous.until);
    day = previous.previousDay;
  }
  return cycleFor(date, day);
}

export function previousCycles(today: string, user: User, count: number): Cycle[] {
  const cycles: Cycle[] = [];
  let cursor = userCycle(today, user);
  while (cycles.length < count) {
    cursor = userCycle(addDays(cursor.start, -1), user);
    cycles.push(cursor);
  }
  return cycles;
}

export async function moveSplit(tx: Db, user: User, channelId: number) {
  const source = user.incomeReceivingChannelId;
  if (!source || source === channelId) return;
  const split = await tx.getRecurringChannelSplit(user.id, source);
  if (!split) return;
  await tx.deleteRecurringChannelSplit(user.id, source);
  // A share for the new receiving channel stays on the source automatically.
  const destinations = split.destinations.filter(part => part.channelId !== channelId);
  if (destinations.length) {
    await tx.upsertRecurringChannelSplit(user.id, { sourceChannelId: channelId, mode: split.mode, destinations });
  }
}

function appliedPlan(user: User, pending: NonNullable<IncomePlan["pending"]>): IncomePlan {
  const plan = { ...user.incomePlan };
  delete plan.pending;
  if (pending.payDay && pending.payDay !== user.payDay) {
    const previous = { start: pending.start, until: pending.from, previousDay: user.payDay };
    plan.history = [...(plan.history ?? []), previous];
  }
  return plan;
}

/** Compute the profile seen after activation without modifying storage. */
export function effectiveIncomeProfile(user: User, today: string): User {
  const pending = user.incomePlan?.pending;
  if (!pending || pending.from > today) return user;
  return {
    ...user,
    incomePlan: appliedPlan(user, pending),
    salary: pending.salary ?? user.salary,
    payDay: pending.payDay ?? user.payDay,
    incomeReceivingChannelId: pending.channelId ?? user.incomeReceivingChannelId,
  };
}

export async function activateIncomePlan(db: Db, user: User, today: string): Promise<User> {
  if (!user.incomePlan?.pending || user.incomePlan.pending.from > today) return user;
  return db.transaction(async tx => {
    await tx.lockUserForChannelMutation(user.id);
    const current = await tx.getUser(user.id);
    if (!current) throw new Error("Missing income profile");
    const pending = current.incomePlan?.pending;
    if (!pending || pending.from > today) return current;
    if (pending.channelId) await moveSplit(tx, current, pending.channelId);
    const changes = {
      incomePlan: appliedPlan(current, pending),
      salary: pending.salary ?? current.salary,
      payDay: pending.payDay ?? current.payDay,
      incomeReceivingChannelId: pending.channelId ?? current.incomeReceivingChannelId,
    };
    await tx.updateUser(user.id, changes);
    return { ...current, ...changes };
  });
}
