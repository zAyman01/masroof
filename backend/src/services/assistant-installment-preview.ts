import { createHash } from "node:crypto";
import type { InstallmentExpenseLinkPreview, LinkInstallmentExpenseInput, PaymentPreview } from "./installments";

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
