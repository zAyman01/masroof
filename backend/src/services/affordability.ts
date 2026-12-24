import { addDays, daysRemaining } from "@masroof/domain/cycle";
import { safeToSpend } from "@masroof/domain/formulas";
import { debtImpact } from "@masroof/domain/debts";
import { installmentImpact } from "@masroof/domain/installments";
import type { Db } from "../db/client";
import { buildSnapshot } from "./ledger";

export async function affordability(db: Db, userId: number, today: string) {
  const current = await buildSnapshot(db, userId, today, { readOnly: true });
  const next = await buildSnapshot(db, userId, addDays(current.current.cycle.end, 1), { readOnly: true });
  // A manually recorded regular salary replaces the simulated posting.
  const recorded = next.current.txns.some(t => t.id > 0 && t.type === "income" && next.categories[t.categoryId]?.key === "salary");
  if (recorded) next.current.txns = next.current.txns.filter(t => t.id !== -2 || t.source !== "salary");

  const live = safeToSpend(current);
  const future = safeToSpend({ ...next, today: next.current.cycle.end });
  // The live snapshot carries arrears forward. The estimate assumes those dues are paid this cycle.
  const closed = current.current.cycle;
  const carried = installmentImpact(current.installments, closed, closed.end).reserve
    + debtImpact(current.debts, closed, closed.end).reserve;
  const cycle = next.current.cycle;
  return {
    current: { ...closed, days: live.daysRemaining, available: live.available },
    next: { ...cycle, days: daysRemaining(cycle.start, cycle), available: future.available + carried },
    assumedSalary: recorded ? 0 : next.current.txns.find(t => t.id === -2 && t.source === "salary")?.amount ?? 0,
    fixed: future.fixed,
    savings: future.goal,
  };
}
