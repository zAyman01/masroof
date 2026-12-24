import type { InstallmentPlanDto } from "./installments";

export type StatementInput = {
  amount: number;
  dueDate: string;
  matches: { rowId: number; amount: number }[];
  recorded: number;
  debited: number;
  fresh: number;
  requestId: string;
};

export type StatementPayment = {
  requestId: string;
  amount: number;
  date: string;
  channelId: number | null;
  transactionId?: number;
};

export type Statement = StatementInput & {
  id: number;
  payment: null | {
    date: string;
    channelId: number | null;
    requestId: string;
    transactionId: number | null;
    linked: boolean;
  };
};

export type StatementList = {
  statements: Statement[];
  eligible: {
    id: number;
    amount: number;
    date: string;
    note: string | null;
    spendingChannelId: number | null;
    merchantNorm: string | null;
  }[];
};

export function statementTotals(bill: Pick<StatementInput, "amount" | "matches" | "recorded" | "debited" | "fresh">) {
  const matched = bill.matches.reduce((sum, item) => sum + item.amount, 0);
  const unknown = bill.amount - matched - bill.recorded - bill.fresh;
  return {
    matched,
    unknown,
    spending: matched + bill.fresh,
    debit: bill.amount - bill.debited,
    valid: bill.amount > 0 && unknown >= 0 && bill.debited <= bill.recorded,
  };
}

/** Paid matches already count in paidAmount. Only open statements restrict direct payment. */
export function availablePlans(plans: InstallmentPlanDto[], statements: Statement[]) {
  const pending = new Map<number, number>();
  const linked = new Set<number>();
  for (const bill of statements) {
    for (const { rowId, amount } of bill.matches) {
      linked.add(rowId);
      if (!bill.payment) pending.set(rowId, (pending.get(rowId) ?? 0) + amount);
    }
  }
  return plans.map((plan) => {
    if (!plan.rows.some((row) => linked.has(row.id))) return plan;
    const rows = plan.rows.map((row) => ({ ...row, matchedAmount: pending.get(row.id) ?? 0 }));
    const next = rows.find((row) => !row.voided && row.plannedAmount > row.paidAmount + row.matchedAmount);
    return {
      ...plan,
      hasStatement: true,
      rows,
      nextDue: next ? {
        rowId: next.id,
        dueDate: next.dueDate,
        amount: next.plannedAmount - next.paidAmount - next.matchedAmount,
      } : null,
    };
  });
}

/** Use the first unsettled statement amount or directly payable row across both due lists. */
export function nextPlanDue(plans: InstallmentPlanDto[]) {
  const first = plans.filter((plan) => !plan.cancelled && plan.nextDue)
    .sort((a, b) => a.nextDue!.dueDate.localeCompare(b.nextDue!.dueDate))[0];
  return first?.nextDue ? { ...first.nextDue, planId: first.id, planName: first.name } : null;
}

export function nextStatement(statements: Statement[]) {
  return statements.filter((bill) => !bill.payment && statementTotals(bill).spending > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
}
