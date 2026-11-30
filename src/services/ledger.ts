import { getCategories } from "../db/categories";
import type { Db } from "../db/client";
import { ensureSalary, getUser, listFixedItems, listGoals, listTxns } from "../db/repo";
import { completedCycles, cycleFor } from "../domain/cycle";
import type { CycleData, LedgerSnapshot } from "../domain/snapshot";
import type { Cycle } from "../domain/types";

/** Completed cycles included in a snapshot. */
const PAST_CYCLES = 6;

/**
 * Build the user's ledger snapshot at `today`. Idempotently adds the current cycle's
 * salary first, so a fresh cycle always has its income. `past` runs from the most recent
 * completed cycle back to the oldest one with at least one txn (so a new user gets []).
 */
export function buildSnapshot(db: Db, userId: number, today: string): LedgerSnapshot {
  const user = getUser(db, userId);
  const cycle = cycleFor(today, user.payDay);
  ensureSalary(db, userId, cycle);
  const load = (c: Cycle): CycleData => ({ cycle: c, txns: listTxns(db, userId, c.start, c.end) });
  const past = completedCycles(today, user.payDay, PAST_CYCLES).map(load);
  // Drop empty cycles older than the user's oldest real history; empty cycles in between stay.
  const oldest = past.findLastIndex((c) => c.txns.length > 0);
  return {
    today,
    salary: user.salary,
    current: load(cycle),
    past: past.slice(0, oldest + 1),
    categories: Object.fromEntries(getCategories(db).map((c) => [c.id, c])),
    fixedItems: listFixedItems(db, userId).map((f) => ({ categoryId: f.categoryId, expected: f.expectedAmount })),
    goals: listGoals(db, userId),
  };
}
