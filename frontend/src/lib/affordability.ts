import { divRoundHalfUp } from "@masroof/domain/money";

export type BudgetWindow = { start: string; end: string; available: number; days: number };
export type ProposedDue = { dueDate: string; amount: number };

export function compareBudget(window: BudgetWindow, rows: ProposedDue[], today: string, down?: ProposedDue) {
  const due = rows.reduce((total, row) => total + (row.dueDate <= window.end &&
    (row.dueDate >= window.start || today >= window.start) ? row.amount : 0), 0);
  const upfront = down && down.dueDate >= today && down.dueDate >= window.start && down.dueDate <= window.end ? down.amount : 0;
  const after = window.available - due - upfront;
  const daily = (amount: number) => divRoundHalfUp(Math.max(0, amount), window.days);
  return { before: window.available, after, dailyBefore: daily(window.available), dailyAfter: daily(after) };
}
