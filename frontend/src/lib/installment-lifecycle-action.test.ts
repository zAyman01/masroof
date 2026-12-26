import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Provider } from "react-redux";
import { InstallmentLifecycleCard } from "@/components/ask/InstallmentLifecycleCard";
import { dict } from "@/lib/i18n";
import { store } from "@/store";
import type { CancellationPreviewDto, RestorePreviewDto, SettlePreviewDto } from "@/services/installments";
import { canConfirmInstallmentLifecycle } from "./installment-lifecycle-action";

const row = { rowId: 3, sequence: 1, dueDate: "2026-12-20", plannedAmount: 1000, paidAmount: 400, unpaid: 600 };
const paidRow = { ...row, rowId: 4, sequence: 2, paidAmount: 1000, unpaid: 0 };
const effect = { available: 2000, safePerDay: 100, installment: 600 };
const common = {
  planId: 2, planName: "Laptop", today: "2026-12-26",
  cycle: { start: "2026-12-01", end: "2026-12-31", lengthDays: 31 },
  reserveBefore: 600, reserveAfter: 0, safeToSpendBefore: effect, safeToSpendAfter: effect,
};
const token = "a".repeat(64);
const settle: SettlePreviewDto = { ...common, date: common.today, amount: 600, allocations: [row],
  defaultCategoryId: 4, defaultChannelId: null };
const cancel: CancellationPreviewDto = { ...common, unpaidAmount: 600, paidAmount: 1400,
  linkedPaymentCount: 2, blocked: null, rows: [row, paidRow] };
const restore: RestorePreviewDto = { ...common, unpaidAmount: 600, overdueAmount: 600,
  becomesCompleted: false, rows: [row, paidRow] };
const payoff = { kind: "settle_installment_plan" as const, planId: 2, previewToken: token, preview: settle,
  input: { date: common.today, amount: 600, categoryId: 4, spendingChannelId: null } };
const cancellation = { kind: "cancel_installment_plan" as const, planId: 2, previewToken: token,
  input: { reason: null }, preview: cancel };
const restoration = { kind: "restore_installment_plan" as const, planId: 2, previewToken: token, preview: restore };

describe("installment lifecycle confirmation", () => {
  it("accepts reviewed actions with previously paid rows in cancellation and restoration", () => {
    expect(canConfirmInstallmentLifecycle(payoff)).toBe(true);
    expect(canConfirmInstallmentLifecycle(cancellation)).toBe(true);
    expect(canConfirmInstallmentLifecycle(restoration)).toBe(true);
    expect(canConfirmInstallmentLifecycle({ ...restoration,
      preview: { ...restore, unpaidAmount: 0, overdueAmount: 0, becomesCompleted: true, rows: [paidRow] } })).toBe(true);
  });

  it("prevents confirming changed, blocked or incomplete previews", () => {
    expect(canConfirmInstallmentLifecycle({ ...payoff, input: { ...payoff.input, amount: 601 } })).toBe(false);
    expect(canConfirmInstallmentLifecycle({ ...payoff, planId: 7 })).toBe(false);
    expect(canConfirmInstallmentLifecycle({ ...payoff, previewToken: "" })).toBe(false);
    expect(canConfirmInstallmentLifecycle({ ...cancellation, preview: { ...cancel,
      blocked: { transactionId: 8, date: common.today, amount: 500, merchantNorm: "Shop" } } })).toBe(false);
    expect(canConfirmInstallmentLifecycle({ ...restoration, preview: { ...restore, rows: [row, row] } })).toBe(false);
  });

  it("shows the reviewed consequences in both languages and disables blocked cancellations", () => {
    for (const lang of ["en", "ar"] as const) {
      const t = dict(lang);
      const renderCard = (action: typeof cancellation) => {
        const providerProps = { store, children: createElement(InstallmentLifecycleCard, { action, t, lang, categories: [] }) };
        return renderToStaticMarkup(createElement(Provider, providerProps));
      };
      const markup = renderCard(cancellation);
      expect(markup).toContain(t.daftarCancelUnpaid);
      expect(markup).toContain(t.daftarPaySafe);
      expect(markup).toContain("Laptop");
      const blocked = renderCard({ ...cancellation, preview: { ...cancel,
        blocked: { transactionId: 8, date: common.today, amount: 500, merchantNorm: "Shop" } } });
      expect(blocked).toContain(t.daftarCancelBlocked);
      expect(blocked).toContain("disabled");
    }
  });
});
