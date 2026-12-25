import { addDays, cycleFor } from "@masroof/domain/cycle";
import type { Cycle, Txn } from "@masroof/domain/types";
import { z } from "zod";
import { incomeChange, moveSplit, userCycle } from "../db/income-plan";
import { ensureSalary, getUser, listTxns } from "../db/repo";
import type { Db, User } from "../db/types";
import { todayCairo } from "../lib/today";
import {
  assertChannelCanReceiveNewRecord, assertNonNegativeCycles, ChannelLedgerConflict,
  cycleAllocations, ensureChannelSalary, loadCycleContext, runChannelLedgerTransaction,
} from "./channel-ledger";

export const incomePatch = incomeChange.extend({
  effective: z.enum(["current", "next"]),
  delayed: z.boolean().optional(),
  cycleStart: z.iso.date().optional(),
}).refine(patch => Object.keys(patch).length > 1)
  .refine(patch => !patch.cycleStart || (patch.delayed === false && Object.keys(patch).length === 3))
  .refine(patch => patch.effective === "current" || patch.delayed === undefined)
  .refine(patch => !patch.delayed || patch.salary === undefined);

type Change = z.infer<typeof incomePatch>;
type Period = { user: User; cycle: Cycle; today: string };

function pendingChange(user: User) {
  const pending = user.incomePlan?.pending;
  if (!pending) return null;
  const { salary, payDay, channelId } = pending;
  return { salary, payDay, channelId };
}

async function schedule(tx: Db, period: Period, patch: Change) {
  const { user, cycle, today } = period;
  const changes = { ...pendingChange(user) };
  if (patch.effective === "next" && patch.salary !== undefined) changes.salary = patch.salary;
  if (patch.effective === "next" && patch.channelId) changes.channelId = patch.channelId;
  if (patch.payDay) changes.payDay = patch.payDay;
  const from = patch.payDay ? addDays(cycleFor(today, patch.payDay).end, 1)
    : user.incomePlan?.pending?.from ?? addDays(cycle.end, 1);
  const pending = { ...changes, from, start: cycle.start };
  await tx.updateUser(user.id, { incomePlan: { ...user.incomePlan, pending } });
}

async function regularEntry(tx: Db, { user, cycle }: Period) {
  const entries = await listTxns(tx, user.id, cycle.start, cycle.end);
  return entries.find(row => row.type === "income" && row.source === "salary");
}

async function correctEntry(tx: Db, period: Period, entry: Txn, patch: Change) {
  const { user, cycle } = period;
  const delayed = { ...user.incomePlan?.delayed };
  const expected = delayed[cycle.start] ?? entry.amount;
  if (patch.delayed) delayed[cycle.start] = expected;
  else if (patch.delayed === false || patch.salary !== undefined) delete delayed[cycle.start];
  const amount = delayed[cycle.start] !== undefined ? 0 : patch.salary ?? expected;
  const spendingChannelId = patch.channelId ?? entry.spendingChannelId;
  if (!await tx.updateTxn(user.id, entry.id, { amount, spendingChannelId })) {
    throw new ChannelLedgerConflict("stale_record", "Salary entry changed");
  }
  if (patch.delayed !== undefined || user.incomePlan?.delayed?.[cycle.start] !== undefined) {
    await tx.updateUser(user.id, { incomePlan: { ...user.incomePlan, delayed } });
  }
}

async function correctCurrent(tx: Db, period: Period, patch: Change) {
  const { user, cycle, today } = period;
  if (patch.channelId) {
    await moveSplit(tx, user, patch.channelId);
    await tx.updateUser(user.id, { incomeReceivingChannelId: patch.channelId });
  }
  const entry = await regularEntry(tx, period);
  if (entry) await correctEntry(tx, period, entry, patch);
  else if (patch.salary) {
    await ensureSalary(tx, user.id, cycle, { user: { ...user, salary: patch.salary,
      incomeReceivingChannelId: patch.channelId ?? user.incomeReceivingChannelId } });
    if (!await regularEntry(tx, period)) throw new ChannelLedgerConflict("stale_record", "Missing salary entry");
  } else if (patch.delayed !== undefined) {
    throw new ChannelLedgerConflict("stale_record", "No salary entry to update");
  }
  await assertNonNegativeCycles(tx, user.id, [cycle.start], today);
}

async function incomeSummary(tx: Db, { user, cycle, today }: Period) {
  const context = await loadCycleContext(tx, user.id, cycle);
  const salary = context.transactions.find(row => row.source === "salary" && row.type === "income");
  const { conflict } = await cycleAllocations(tx, user.id, context, today);
  return {
    salary: user.salary, postedSalary: salary?.amount ?? 0,
    delayed: user.incomePlan?.delayed?.[cycle.start] !== undefined,
    delayedAmount: user.incomePlan?.delayed?.[cycle.start],
    outstanding: Object.entries(user.incomePlan?.delayed ?? {})
      .filter(([start]) => start < cycle.start).map(([start, amount]) => ({ start, amount })),
    payDay: user.payDay, channelId: salary?.spendingChannelId ?? user.incomeReceivingChannelId,
    nextPayday: addDays(cycle.end, 1), pending: pendingChange(user), allocationConflict: conflict,
  };
}

export function monthlyIncome(db: Db, userId: number, date = todayCairo()) {
  const today = todayCairo();
  return runChannelLedgerTransaction(db, userId, async tx => {
    const user = await getUser(tx, userId);
    const cycle = userCycle(date, user);
    if (cycle.start <= today && today <= cycle.end) await ensureChannelSalary(tx, user, cycle);
    return incomeSummary(tx, { user, cycle, today });
  });
}

async function validateSource(tx: Db, user: User, channelId: number) {
  await assertChannelCanReceiveNewRecord(tx, user.id, channelId);
  if (channelId !== user.incomeReceivingChannelId && await tx.getRecurringChannelSplit(user.id, channelId)) {
    throw new ChannelLedgerConflict("stale_record", "The selected channel already has a split");
  }
}

function correctionCycle(user: User, cycle: Cycle, start?: string) {
  if (!start) return cycle;
  if (start >= cycle.start || user.incomePlan?.delayed?.[start] === undefined) {
    throw new ChannelLedgerConflict("stale_record", "No delayed salary for this cycle");
  }
  return userCycle(start, user);
}

export function changeIncome(db: Db, userId: number, patch: Change, today = todayCairo()) {
  return runChannelLedgerTransaction(db, userId, async tx => {
    const user = await getUser(tx, userId, today);
    const cycle = userCycle(today, user);
    if (patch.channelId) await validateSource(tx, user, patch.channelId);
    await ensureChannelSalary(tx, user, cycle);
    if (patch.effective === "current") {
      const target = correctionCycle(user, cycle, patch.cycleStart);
      await correctCurrent(tx, { user, cycle: target, today }, patch);
    }
    const current = await getUser(tx, userId, today);
    if (patch.effective === "next" || patch.payDay) await schedule(tx, { user: current, cycle, today }, patch);
    const updated = await getUser(tx, userId, today);
    return incomeSummary(tx, { user: updated, cycle: userCycle(today, updated), today });
  });
}
