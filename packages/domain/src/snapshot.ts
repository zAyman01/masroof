import type { DebtsState } from "./debts";
import type { InstallmentsState } from "./installments";
import type { Category, Cycle, Piasters, Txn } from "./types";

export type CycleData = { cycle: Cycle; txns: Txn[] };

/**
 * Immutable view of one user's ledger at `today`. Built by `services/ledger.ts`;
 * every formula and detector is a pure function of it.
 */
export type LedgerSnapshot = {
  today: string;
  salary: Piasters;
  current: CycleData;
  /** Completed cycles, most recent first, at most 6. */
  past: CycleData[];
  categories: Record<number, Category>;
  /**
   * The monthly commitments, active ones and retired ones together.
   *
   * A cost that was moved into an installment plan keeps its row: it stops reserving from the
   * cycle the move happened in, so the cycles that closed before it keep the reserve they had.
   */
  fixedItems: {
    /** The cost's own id: it is what a move retires. */
    id?: number;
    categoryId: number;
    expected: Piasters;
    /** The Pay Cycle the cost stopped reserving from; unset while the cost is still active. */
    retiredFrom?: string | null;
  }[];
  /** Scheduled installments and the payments linked to them; absent means none. */
  installments?: InstallmentsState;
  /** The flexible personal debts and the repayments that reduce them; absent means none. */
  debts?: DebtsState;
  goals: {
    id: number;
    name: string;
    target: Piasters;
    saved: Piasters;
    deadline: string | null;
    monthlyContribution: Piasters;
  }[];
};
