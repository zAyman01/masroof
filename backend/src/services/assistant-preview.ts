import { createHash } from "node:crypto";
import type { DebtPaymentPreview } from "./debts";

/** Bind the displayed repayment effects and selected channel to the owner. */
export function debtPaymentToken(userId: number, preview: DebtPaymentPreview, channelId: number | null): string {
  return createHash("sha256").update(JSON.stringify(["pay_debt", userId, preview, channelId])).digest("hex");
}
