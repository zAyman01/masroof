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
  fixedItems: { categoryId: number; expected: Piasters }[];
  /** Scheduled installments and the payments linked to them; absent means none. */
  installments?: InstallmentsState;
  goals: {
    id: number;
    name: string;
    target: Piasters;
    saved: Piasters;
    deadline: string | null;
    monthlyContribution: Piasters;
  }[];
};
