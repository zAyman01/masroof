import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MovePreviewPanel } from "@/components/channels/MoveToInstallmentsSheet";
import { dict } from "@/lib/i18n";
import type { MovePreviewDto } from "@/services/installments";

/**
 * The preview of a moved cost: the cost's reserve is released, the plan takes it over, and the
 * category's own spending shows on its own.
 */
const preview: MovePreviewDto = {
  fixedItemId: 3,
  name: "Phone",
  categoryId: 6,
  categoryNameAr: "التسوق",
  categoryNameEn: "Shopping",
  expectedAmount: 150_000,
  today: "2027-01-10",
  cycle: { start: "2026-12-25", end: "2027-01-24", lengthDays: 31 },
  plan: {
    name: "Phone",
    categoryId: 6,
    monthlyAmount: 150_000,
    nextDueDate: "2027-01-24",
    paymentsRemaining: 3,
    rows: [
      { dueDate: "2027-01-24", plannedAmount: 150_000 },
      { dueDate: "2027-02-24", plannedAmount: 150_000 },
      { dueDate: "2027-03-24", plannedAmount: 150_000 },
    ],
  },
  fixedTotalBefore: 150_000,
  fixedTotalAfter: 0,
  installmentTotalBefore: 0,
  installmentTotalAfter: 150_000,
  planReserve: 150_000,
  categorySpent: 40_000,
  currentDue: { dueDate: "2027-01-24", amount: 150_000, unpaid: 150_000 },
  linkable: [],
  safeToSpendBefore: { available: 850_000, safePerDay: 20_000, installment: 0, fixed: 150_000, variable: 0 },
  safeToSpendAfter: { available: 810_000, safePerDay: 19_000, installment: 150_000, fixed: 0, variable: 40_000 },
  defaultChannelId: 1,
};

function panel(lang: "ar" | "en", over: Partial<MovePreviewDto> = {}): string {
  return renderToStaticMarkup(
    createElement(MovePreviewPanel, { preview: { ...preview, ...over }, t: dict(lang), lang }),
  );
}

describe("the preview of a moved cost", () => {
  it("shows the reserve and Safe-to-Spend before and after", () => {
    const markup = panel("en");
    // The Pay Cycle it is about.
    expect(markup).toContain("<bdi>25 Dec 2026</bdi>");
    expect(markup).toContain("<bdi>24 Jan 2027</bdi>");
    // The commitments before and after, and the plan's own reserve.
    expect(markup).toContain("The monthly commitments this cycle");
    expect(markup).toContain("The plan&#x27;s reserve this cycle");
    expect(markup).toContain("1,500 EGP");
    // The money available, before and after.
    expect(markup).toContain("Available to spend");
    expect(markup).toContain("8,500 EGP");
    expect(markup).toContain("8,100 EGP");
  });

  it("explains what changes: the reserve is released and the plan takes it over", () => {
    const markup = panel("en");
    expect(markup).toContain("1,500 EGP of the monthly commitments is released from this cycle.");
    expect(markup).toContain("The plan reserves 1,500 EGP in this cycle.");
  });

  it("explains the spending of the shared category", () => {
    const markup = panel("en");
    // The apostrophe is escaped in the markup, so the sentence is read in two parts.
    expect(markup).toContain("This category spent 400 EGP this cycle; that spending is no longer covered by the cost");
    expect(markup).toContain("s reserve.");
    // The money available goes down by what the category spent.
    expect(markup).toContain("The money available to spend goes down by 400 EGP.");
  });

  it("says so when the money available goes up", () => {
    const markup = panel("en", {
      categorySpent: 0,
      safeToSpendBefore: { available: 800_000, safePerDay: 20_000, installment: 0, fixed: 200_000, variable: 0 },
      safeToSpendAfter: { available: 950_000, safePerDay: 24_000, installment: 50_000, fixed: 0, variable: 0 },
    });
    expect(markup).toContain("The money available to spend goes up by 1,500 EGP.");
    expect(markup).not.toContain("goes down by");
  });

  it("writes the Arabic figures, dates and words", () => {
    const markup = panel("ar");
    expect(markup).toContain("<bdi>25 ديسمبر 2026</bdi>");
    expect(markup).toContain("<bdi>24 يناير 2027</bdi>");
    expect(markup).toContain("١٬٥٠٠ ج.م");
    expect(markup).toContain("المصاريف الثابتة في الدورة");
    expect(markup).toContain("المتاح للصرف");
    expect(markup).toContain("حجز ١٬٥٠٠ ج.م من المصاريف الثابتة هيرجع من الدورة دي.");
  });

  it("is read-only: it holds no button that writes anything", () => {
    const markup = panel("en");
    expect(markup).not.toContain("<button");
    expect(markup).not.toContain("<input");
  });
});
