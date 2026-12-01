import { getCategories } from "../db/categories";
import type { Db } from "../db/client";
import { ensureSalary, getUser, listFixedItems, listGoals, listTxns } from "../db/repo";
import { CONFIG } from "@masroof/domain/config";
import { completedCycles, cycleFor } from "@masroof/domain/cycle";
import type { CycleData, LedgerSnapshot } from "@masroof/domain/snapshot";
import type { Cycle } from "@masroof/domain/types";

/**
 * Build the user's ledger snapshot at `today`. Idempotently adds the current cycle's
 * salary first, so a fresh cycle always has its income. `past` runs from the most recent
 * completed cycle back to the oldest one with at least one txn.
 */
export async function buildSnapshot(db: Db, userId: number, today: string): Promise<LedgerSnapshot> {
  const user = await getUser(db, userId);
  const cycle = cycleFor(today, user.payDay);
  await ensureSalary(db, userId, cycle);
  const load = async (c: Cycle): Promise<CycleData> => ({ cycle: c, txns: await listTxns(db, userId, c.start, c.end) });
  const cycles = completedCycles(today, user.payDay, CONFIG.lookbackCycles);
  const past = await Promise.all(cycles.map(load));
  const oldest = past.findLastIndex((c) => c.txns.length > 0);
  return {
    today,
    salary: user.salary,
    current: await load(cycle),
    past: past.slice(0, oldest + 1),
    categories: Object.fromEntries((await getCategories(db)).map((c) => [c.id, c])),
    fixedItems: (await listFixedItems(db, userId)).map((f) => ({ categoryId: f.categoryId, expected: f.expectedAmount })),
    goals: await listGoals(db, userId),
  };
}
