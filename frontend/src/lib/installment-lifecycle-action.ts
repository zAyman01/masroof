import type { CancellationPreviewDto, RestorePreviewDto, SettlePreviewDto } from "@/services/installments";

export type InstallmentLifecycleAction =
  | { kind: "settle_installment_plan"; planId: number; input: { date: string; amount: number; categoryId: number; spendingChannelId: number | null }; preview: SettlePreviewDto; previewToken: string }
  | { kind: "cancel_installment_plan"; planId: number; input: { reason: string | null }; preview: CancellationPreviewDto; previewToken: string }
  | { kind: "restore_installment_plan"; planId: number; preview: RestorePreviewDto; previewToken: string };

export function canConfirmInstallmentLifecycle(action: InstallmentLifecycleAction): boolean {
  const positive = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
  const nonnegative = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const date = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
  const p = action.preview;
  if (!positive(action.planId) || typeof action.previewToken !== "string" || !/^[a-f0-9]{64}$/.test(action.previewToken) ||
    !p || p.planId !== action.planId || typeof p.planName !== "string" || !p.planName.trim() ||
    !nonnegative(p.reserveBefore) || !nonnegative(p.reserveAfter) ||
    !p.safeToSpendBefore || !p.safeToSpendAfter ||
    ![p.safeToSpendBefore.available, p.safeToSpendAfter.available, p.safeToSpendBefore.safePerDay, p.safeToSpendAfter.safePerDay].every(Number.isSafeInteger)) return false;
  const rows = action.kind === "settle_installment_plan" ? action.preview.allocations : action.preview.rows;
  if (!Array.isArray(rows) || !rows.length || rows.some((r) => !r || !positive(r.rowId) || !positive(r.sequence) ||
    !date(r.dueDate) || !positive(r.plannedAmount) || !nonnegative(r.paidAmount) ||
    !nonnegative(r.unpaid) || (action.kind === "settle_installment_plan" && !positive(r.unpaid)) ||
    r.plannedAmount - r.paidAmount !== r.unpaid) ||
    new Set(rows.map((r) => r.rowId)).size !== rows.length) return false;
  const total = rows.reduce((sum, r) => sum + r.unpaid, 0);
  if (!Number.isSafeInteger(total)) return false;
  if (action.kind === "settle_installment_plan") {
    return !!action.input && date(action.input.date) && action.input.date === action.preview.date &&
      positive(action.input.amount) && action.input.amount === action.preview.amount && total === action.preview.amount &&
      positive(action.input.categoryId) && (action.input.spendingChannelId === null || positive(action.input.spendingChannelId));
  }
  if (action.kind === "cancel_installment_plan") {
    return !!action.input && (action.input.reason === null || typeof action.input.reason === "string" && action.input.reason.length <= 300) &&
      action.preview.blocked === null && total === action.preview.unpaidAmount && nonnegative(action.preview.paidAmount) &&
      nonnegative(action.preview.linkedPaymentCount);
  }
  return total === action.preview.unpaidAmount && nonnegative(action.preview.overdueAmount) &&
    action.preview.overdueAmount <= total && typeof action.preview.becomesCompleted === "boolean";
}
