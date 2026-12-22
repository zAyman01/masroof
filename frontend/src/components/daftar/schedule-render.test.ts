import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlanCard } from "@/components/daftar/DaftarView";
import { ScheduleEditor } from "@/components/daftar/ScheduleEditor";
import { ScheduleReview } from "@/components/daftar/ScheduleReview";
import { dict } from "@/lib/i18n";
import { applyDraftChange, equalDrafts } from "@/lib/installments";
import type { InstallmentPlanDto } from "@/services/installments";

/** The reviewed unequal schedule: first 1,500, fourth 1,200, last 500. */
const schedule = applyDraftChange(equalDrafts("2027-01-31", 6, 100_000), { index: 0, scope: "one", amount: 150_000 });
const changed = applyDraftChange(schedule, { index: 3, scope: "one", amount: 120_000 });
const last = applyDraftChange(changed, { index: 5, scope: "one", amount: 50_000 });

function editor(lang: "ar" | "en"): string {
  return renderToStaticMarkup(
    createElement(ScheduleEditor, {
      t: dict(lang),
      lang,
      rows: last,
      changed: [true, false, false, true, false, true],
      regularAmount: 100_000,
      onChange: () => {},
    }),
  );
}

function review(lang: "ar" | "en", rows: Parameters<typeof ScheduleReview>[0]["rows"]): string {
  return renderToStaticMarkup(
    createElement(ScheduleReview, {
      t: dict(lang),
      lang,
      rows,
      onEdit: () => {},
      onCancel: () => {},
      onConfirm: () => {},
      saving: false,
      errorKey: null,
    }),
  );
}

/** A plan with one settled payment, one partly paid and four unpaid ones. */
const plan = {
  id: 1,
  name: "Phone",
  categoryId: 2,
  monthlyAmount: 100_000,
  frequency: "monthly",
  anchorDay: 31,
  nextDueDate: "2027-01-31",
  provider: null,
  purchaseDate: null,
  cashPrice: null,
  financedAmount: null,
  downPaymentAmount: null,
  downPaymentDate: null,
  priorCount: 5,
  priorAmount: 750_000,
  priorLastPaidDate: "2026-10-31",
  notes: null,
  createdAt: 0,
  remainingAmount: 400_000,
  remainingCount: 4,
  totalCount: 6,
  paidCount: 1,
  paidAmount: 200_000,
  nextDue: { rowId: 3, dueDate: "2027-03-31", amount: 100_000 },
  lastDueDate: "2027-06-30",
  overdue: false,
  completed: false,
  rows: [
    { id: 1, sequence: 1, dueDate: "2027-01-31", plannedAmount: 100_000, paidAmount: 100_000, status: "settled", voided: false },
    { id: 2, sequence: 2, dueDate: "2027-02-28", plannedAmount: 100_000, paidAmount: 40_000, status: "partially_paid", voided: false },
    { id: 3, sequence: 3, dueDate: "2027-03-31", plannedAmount: 100_000, paidAmount: 0, status: "unpaid", voided: false },
    { id: 4, sequence: 4, dueDate: "2027-04-30", plannedAmount: 100_000, paidAmount: 0, status: "unpaid", voided: false },
    { id: 5, sequence: 5, dueDate: "2027-05-31", plannedAmount: 100_000, paidAmount: 0, status: "unpaid", voided: false },
    { id: 6, sequence: 6, dueDate: "2027-06-30", plannedAmount: 100_000, paidAmount: 0, status: "unpaid", voided: false },
  ],
  payments: [],
} satisfies InstallmentPlanDto;

describe("the schedule in both directions", () => {
  it("writes the English figures and dates, isolated", () => {
    const markup = editor("en");
    expect(markup).toContain("6,200 EGP");
    expect(markup).toContain(">31 Jan 2027</bdi>");
    expect(markup).toContain("<bdi>30 Jun 2027</bdi>");
    expect(markup).toContain("6 payments");
  });

  it("writes the Arabic figures and dates, isolated", () => {
    const markup = editor("ar");
    expect(markup).toContain("٦٬٢٠٠ ج.م");
    expect(markup).toContain(">31 يناير 2027</bdi>");
    expect(markup).toContain("<bdi>30 يونيو 2027</bdi>");
  });

  it("marks the changed payments", () => {
    const markup = editor("en");
    // The first, fourth and last payment were changed: they carry the note tint.
    expect(markup.match(/bg-note\/30/g)).toHaveLength(3);
  });

  it("lists every payment, the total and the last date in the review", () => {
    const markup = review("en", last.map((row) => ({ dueDate: row.dueDate, amount: row.amount, paidAmount: 0, status: "unpaid" as const })));
    expect(markup).toContain("6,200 EGP");
    expect(markup).toContain("<bdi>30 Jun 2027</bdi>");
    for (let index = 1; index <= 6; index += 1) expect(markup).toContain(`>${index}</span>`);
  });

  it("checks only the settled payments and tells a partly paid one apart", () => {
    const markup = review("en", [
      { dueDate: "2027-01-31", amount: 100_000, paidAmount: 100_000, status: "settled" },
      { dueDate: "2027-02-28", amount: 100_000, paidAmount: 40_000, status: "partially_paid" },
      { dueDate: "2027-03-31", amount: 100_000, paidAmount: 0, status: "unpaid" },
    ]);
    expect(markup.match(/lucide-check/g)).toHaveLength(1);
    expect(markup).toContain("paid");
    expect(markup).toContain("left");
    expect(markup).toContain("400 EGP");
    expect(markup).toContain("600 EGP");
    expect(markup).toContain("Paid so far");
  });
});

describe("the plan card", () => {
  it("shows the payments made before tracking and what was paid in all", () => {
    const markup = renderToStaticMarkup(
      createElement(PlanCard, { plan, category: undefined, t: dict("en"), lang: "en", onPay: () => {}, onLink: () => {}, onUnlink: () => {}, onEdit: () => {} }),
    );
    expect(markup).toContain("5 paid before tracking");
    expect(markup).toContain("7,500 EGP");
    // The baseline plus the linked payments.
    expect(markup).toContain("9,500 EGP");
  });

  it("leaves the baseline out when it is unknown", () => {
    const without = { ...plan, priorCount: null, priorAmount: null };
    const markup = renderToStaticMarkup(
      createElement(PlanCard, { plan: without, category: undefined, t: dict("en"), lang: "en", onPay: () => {}, onLink: () => {}, onUnlink: () => {}, onEdit: () => {} }),
    );
    expect(markup).not.toContain("paid before tracking");
    expect(markup).toContain("2,000 EGP");
  });

  it("lists the linked payments and offers to unlink them", () => {
    const linked = {
      ...plan,
      payments: [
        {
          id: 7,
          transactionId: 42,
          rowId: 3,
          sequence: 3,
          amount: 100_000,
          date: "2027-03-10",
          categoryId: 9,
          categoryNameAr: "التسوق",
          categoryNameEn: "Shopping",
          spendingChannelId: 1,
          channelName: "Cash",
          merchantNorm: "phone shop",
          note: "",
        },
      ],
    };
    const markup = renderToStaticMarkup(
      createElement(PlanCard, { plan: linked, category: undefined, t: dict("en"), lang: "en", onPay: () => {}, onLink: () => {}, onUnlink: () => {}, onEdit: () => {} }),
    );
    expect(markup).toContain("Expenses linked to this plan");
    expect(markup).toContain("1,000 EGP");
    expect(markup).toContain("Shopping · Cash");
    expect(markup).toContain("Unlink");
  });

  it("reads a plan from an older API that has no linked payments yet", () => {
    // The #41 API answered without the linked payments: the card has to read them as none.
    const legacy: InstallmentPlanDto = { ...plan };
    delete legacy.payments;
    const markup = renderToStaticMarkup(
      createElement(PlanCard, { plan: legacy, category: undefined, t: dict("en"), lang: "en", onPay: () => {}, onLink: () => {}, onUnlink: () => {}, onEdit: () => {} }),
    );
    expect(markup).toContain("Phone");
    expect(markup).not.toContain("Expenses linked to this plan");
  });
});
