import { createHash } from "node:crypto";
import type { InstallmentExpenseLinkPreview, LinkInstallmentExpenseInput, PaymentPreview } from "./installments";
import type { SettlePreview, CancellationPreview, RestorePreview } from "./installments";

export type ReviewedInstallmentPaymentInput = {
  rowId: number; amount: number; date: string; categoryId: number; spendingChannelId: number | null;
};

/** Bind all reviewed effects and selected inputs to the profile. */
export function installmentPaymentToken(
  userId: number, preview: PaymentPreview | InstallmentExpenseLinkPreview,
  input: ReviewedInstallmentPaymentInput | LinkInstallmentExpenseInput,
): string {
  return createHash("sha256").update(JSON.stringify(["installment_payment", userId, preview, input])).digest("hex");
}

/** Bind the lifecycle review and chosen inputs to the profile. */
export function installmentPlanLifecycleToken(
  userId: number, kind: string, planId: number, input: unknown,
  preview: SettlePreview | CancellationPreview | RestorePreview,
): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
    }
    return value;
  };
  return createHash("sha256").update(JSON.stringify(canonical([kind, userId, planId, input, preview]))).digest("hex");
}
