import type { AgentAction } from "./actions";

/** The server-reviewed schedule. All monetary values are in piasters. */
export type InstallmentPlanSnapshot = {
  name: string;
  categoryId: number;
  categoryNameAr: string;
  categoryNameEn: string;
  monthlyAmount: number;
  anchorDay: number;
  nextDueDate: string;
  paymentCount: number;
  totalAmount: number;
  rows: { id?: number; dueDate: string; plannedAmount: number; paidAmount: number }[];
  provider: string | null;
  purchaseDate: string | null;
  cashPrice: number | null;
  financedAmount: number | null;
  downPaymentAmount: number | null;
  downPaymentDate: string | null;
  priorCount: number | null;
  priorAmount: number | null;
  priorLastPaidDate: string | null;
  notes: string | null;
};

export type InstallmentPlanPreview = {
  before: InstallmentPlanSnapshot | null;
  after: InstallmentPlanSnapshot;
};

type PlanFacts = Pick<InstallmentPlanSnapshot, "provider" | "purchaseDate" | "cashPrice" | "financedAmount" |
  "downPaymentAmount" | "downPaymentDate" | "priorCount" | "priorAmount" | "priorLastPaidDate" | "notes">;

export type NewInstallmentPlanInput = Partial<PlanFacts> & {
  name: string;
  categoryId?: number;
  monthlyAmount: number;
  nextDueDate: string;
  paymentsRemaining?: number;
  schedule?: { dueDate: string; plannedAmount: number }[];
};

export type UpdateInstallmentPlanInput = Partial<PlanFacts> & {
  name?: string;
  categoryId?: number;
  monthlyAmount?: number;
  anchorDay?: number;
  schedule?: { id?: number; dueDate: string; plannedAmount: number }[];
  paidRowIds?: number[];
};

export type InstallmentAction = Extract<AgentAction, { kind: "create_installment_plan" | "update_installment_plan" }>;

/** Only a complete, internally consistent schedule can be confirmed. */
export function canConfirmInstallmentAction(action: InstallmentAction): boolean {
  const money = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
  const date = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
  const validSnapshot = (s: InstallmentPlanSnapshot | null | undefined) => {
    if (!s || typeof s.name !== "string" || !s.name.trim() || !money(s.categoryId) ||
      !s.categoryNameAr || !s.categoryNameEn || !money(s.monthlyAmount) ||
      !Number.isInteger(s.anchorDay) || s.anchorDay < 1 || s.anchorDay > 31 || !date(s.nextDueDate) ||
      !Number.isSafeInteger(s.paymentCount) || s.paymentCount < 1 || !money(s.totalAmount) ||
      !Array.isArray(s.rows) || !s.rows.length || s.rows.length !== s.paymentCount ||
      [s.cashPrice, s.financedAmount, s.downPaymentAmount, s.priorCount, s.priorAmount]
        .some((n) => n !== null && (!Number.isSafeInteger(n) || n < 0)) ||
      [s.purchaseDate, s.downPaymentDate, s.priorLastPaidDate].some((d) => d !== null && !date(d)) ||
      [s.provider, s.notes].some((v) => v !== null && typeof v !== "string")) return false;
    let total = 0;
    let previous = "";
    for (const row of s.rows) {
      if (!row || !date(row.dueDate) || row.dueDate < previous || !money(row.plannedAmount) ||
        !Number.isSafeInteger(row.paidAmount) || row.paidAmount < 0 || row.paidAmount > row.plannedAmount) return false;
      total += row.plannedAmount;
      previous = row.dueDate;
    }
    const next = s.rows.find((row) => row.paidAmount < row.plannedAmount);
    return Number.isSafeInteger(total) && total === s.totalAmount && (!next || s.nextDueDate === next.dueDate);
  };
  return !!action.preview && validSnapshot(action.preview.after) && (action.kind === "create_installment_plan"
    ? action.preview.before === null
    : money(action.planId) && typeof action.previewToken === "string" && !!action.previewToken && validSnapshot(action.preview.before));
}
