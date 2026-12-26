import { safeToSpend, type SafeToSpend } from "@masroof/domain/formulas";
import { installmentImpact, type InstallmentsState } from "@masroof/domain/installments";
import type { LedgerSnapshot } from "@masroof/domain/snapshot";
import type { Cycle, Piasters } from "@masroof/domain/types";

/** Negative, so it can never collide with a saved transaction id; only used for the preview snapshot. */
export const PREVIEW_TXN_ID = -1;

type SpendingSummary = Pick<SafeToSpend, "available" | "safePerDay" | "installment">;

export type BudgetChange = {
  reserveBefore: Piasters;
  reserveAfter: Piasters;
  safeToSpendBefore: SpendingSummary;
  safeToSpendAfter: SpendingSummary;
};

function spendingSummary(snapshot: LedgerSnapshot): SpendingSummary {
  const { available, safePerDay, installment } = safeToSpend(snapshot);
  return { available, safePerDay, installment };
}

/** The state of one plan: its rows, their payments and its cancellation periods. */
function planOnlyState(state: InstallmentsState, planId: number): InstallmentsState {
  const rows = state.rows.filter((row) => row.planId === planId);
  const rowIds = new Set(rows.map((row) => row.id));
  return {
    rows,
    payments: state.payments.filter((payment) => rowIds.has(payment.scheduleId)),
    ...(state.cancellations
      ? { cancellations: state.cancellations.filter((period) => period.planId === planId) }
      : {}),
  };
}

type BudgetPreviewInput = {
  snapshot: LedgerSnapshot;
  before: InstallmentsState;
  after: InstallmentsState;
  cycle: Cycle;
  today: string;
  scope: "all" | { planId: number };
};

/** The reserve can describe one plan. Safe-to-Spend always covers the whole ledger. */
export function previewBudgetChange({ snapshot, before, after, cycle, today, scope }: BudgetPreviewInput): BudgetChange {
  function reserve(state: InstallmentsState) {
    const scopedState = scope === "all" ? state : planOnlyState(state, scope.planId);
    return installmentImpact(scopedState, cycle, today).reserve;
  }

  return {
    reserveBefore: reserve(before),
    reserveAfter: reserve(after),
    safeToSpendBefore: spendingSummary(snapshot),
    safeToSpendAfter: spendingSummary({ ...snapshot, installments: after }),
  };
}
