import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlanCard } from "@/components/daftar/DaftarView";
import { ScheduleEditor } from "@/components/daftar/ScheduleEditor";
import { ScheduleReview } from "@/components/daftar/ScheduleReview";
import { Provider } from "react-redux";
import { makeStore } from "@/store";
import { GameyaSection } from "./GameyaSection";
import { StatementSection } from "./StatementSection";
import { availablePlans, nextPlanDue, nextStatement, statementTotals, type Statement } from "@/services/statements";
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

/** Renders a plan card the way the Daftar does. */
function card(plan: InstallmentPlanDto, lang: "ar" | "en" = "en"): string {
  return renderToStaticMarkup(
    createElement(PlanCard, {
      plan,
      category: undefined,
      t: dict(lang),
      lang,
      onPay: () => {},
      onLink: () => {},
      onUnlink: () => {},
      onEdit: () => {},
      onAction: () => {},
      onUnlinkPayoff: () => {},
      onUndoPayoff: () => {},
    }),
  );
}

describe("the plan card", () => {
  it("shows the payments made before tracking and what was paid in all", () => {
    const markup = card(plan);
    expect(markup).toContain("5 paid before tracking");
    expect(markup).toContain("7,500 EGP");
    // The baseline plus the linked payments.
    expect(markup).toContain("9,500 EGP");
  });

  it("leaves the baseline out when it is unknown", () => {
    const without = { ...plan, priorCount: null, priorAmount: null };
    const markup = card(without);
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
    const markup = card(linked);
    expect(markup).toContain("Expenses linked to this plan");
    expect(markup).toContain("1,000 EGP");
    expect(markup).toContain("Shopping · Cash");
    expect(markup).toContain("Unlink");
  });

  it("reads a plan from an older API that has no linked payments yet", () => {
    // The #41 API answered without the linked payments: the card has to read them as none.
    const legacy: InstallmentPlanDto = { ...plan };
    delete legacy.payments;
    const markup = card(legacy);
    expect(markup).toContain("Phone");
    expect(markup).not.toContain("Expenses linked to this plan");
  });

  it("offers to settle the rest, to cancel the plan and to delete it when it has no payments", () => {
    const markup = card(plan);
    expect(markup).toContain("Settle the rest");
    expect(markup).toContain("Cancel the plan");
    expect(markup).toContain("Delete the plan");
  });

  it("lists the payoff and offers to remove it", () => {
    const paid = {
      ...plan,
      settlements: [
        {
          id: 3,
          transactionId: 91,
          planId: 1,
          amount: 400_000,
          date: "2027-03-31",
          categoryId: 9,
          categoryNameAr: "التسوق",
          categoryNameEn: "Shopping",
          spendingChannelId: 1,
          channelName: "Cash",
          merchantNorm: "phone shop",
          note: "",
          allocations: [{ rowId: 3, sequence: 3, amount: 100_000 }],
        },
      ],
    };
    const markup = card(paid);
    expect(markup).toContain("Paid off in one payment");
    expect(markup).toContain("4,000 EGP");
    // The payoff can be undone, and the button says what it undoes.
    expect(markup).toContain("Undo the payoff: Phone");
    // The plan has a payoff now, so it is not deleted.
    expect(markup).not.toContain("Delete the plan");
  });

  it("shows a cancelled plan in the history with its snapshot, and offers to restore it", () => {
    const cancelled: InstallmentPlanDto = {
      ...plan,
      remainingAmount: 0,
      remainingCount: 0,
      completed: false,
      cancelled: true,
      cancelledAt: "2027-03-31",
      cancellationReason: "bought it cash",
      cancelledUnpaidAmount: 400_000,
      cancellations: [{ startedAt: "2027-03-31", endedAt: null, unpaidAmount: 400_000, reason: "bought it cash" }],
      nextDue: null,
    };
    const markup = card(cancelled);
    expect(markup).toContain("Cancelled");
    expect(markup).toContain("31 Mar 2027");
    expect(markup).toContain("4,000 EGP");
    expect(markup).toContain("bought it cash");
    expect(markup).toContain("Restore the plan");
    // A cancelled plan takes no new payment and no new link.
    expect(markup).not.toContain("Record installment payment");
    expect(markup).not.toContain("Link an existing expense");
    expect(markup).not.toContain("Settle the rest");
  });

  it("writes the cancelled plan in Arabic too", () => {
    const cancelled: InstallmentPlanDto = {
      ...plan,
      cancelled: true,
      cancelledAt: "2027-03-31",
      cancelledUnpaidAmount: 400_000,
      nextDue: null,
    };
    const markup = card(cancelled, "ar");
    expect(markup).toContain("ملغاة");
    expect(markup).toContain("رجّع الخطة");
  });
});

describe("Gam’eya contributions and payout", () => {
  it.each(["en", "ar"] as const)("shows remaining contributions independently of receipt in %s", (lang) => {
    const t = dict(lang);
    const gameya = {
      planId: plan.id,
      frequency: "monthly" as const,
      expectedGross: 2_000_000,
      turnDate: "2027-01-10",
      completedGross: null,
      grossReceived: 2_000_000,
      received: true,
      payouts: [{
        id: 4,
        date: "2027-01-10",
        amount: 1_800_000,
        spendingChannelId: 1,
        withheldRowId: 1,
        withheldAmount: 200_000,
      }],
    };
    const providerProps = { store: makeStore(), children: null };
    function render(received: boolean) {
      return renderToStaticMarkup(
        createElement(Provider, { ...providerProps },
          createElement(GameyaSection, {
            t, lang, today: "2027-01-12", plans: [{ ...plan, gameya: { ...gameya, received } }], onPay: () => {},
          }),
        ),
      );
    }
    const markup = render(true);
    expect(markup).toContain(t.gameyaReceived);
    expect(markup).toContain(t.gameyaCorrect);
    expect(markup).toContain(t.gameyaPay);
    expect(markup).toContain(t.gameyaWithheld);
    expect(markup).not.toContain(t.gameyaPayout);
    expect(markup).not.toContain(t.gameyaFinished);
    if (lang === "en") {
      expect(markup).toContain("18,000 EGP");
      expect(markup).toContain("20,000 EGP");
    }
    const pending = render(false);
    expect(pending).toContain(t.gameyaPay);
    expect(pending).toContain(t.gameyaPayout);
    expect(t.gameyaPay).not.toBe(t.gameyaPayout);
  });
});

describe("card statements", () => {
  const installments = [{ ...plan, rows: plan.rows.map((row) => row.id === 2 ? { ...row, status: "settled" as const, paidAmount: row.plannedAmount } : row) }];
  const bill: Statement = {
    id: 1, amount: 500_000, dueDate: "2027-04-05", recorded: 200_000, debited: 50_000, fresh: 150_000,
    matches: [{ rowId: 3, amount: 100_000 }, { rowId: 4, amount: 50_000 }], requestId: "bill", payment: null,
  };

  it("leaves the unmatched portion on the plan and restores the original date on removal", () => {
    const adjusted = availablePlans(installments, [bill]);
    expect(statementTotals(bill)).toMatchObject({ matched: 150_000, unknown: 0, debit: 450_000, spending: 300_000 });
    expect(nextPlanDue(adjusted)).toMatchObject({ amount: 50_000, dueDate: "2027-04-30" });
    expect(adjusted[0]?.rows[0]?.matchedAmount).toBe(0);
    expect(nextStatement([bill])?.dueDate).toBe("2027-04-05");
    expect(nextPlanDue(availablePlans(installments, []))).toMatchObject({ amount: 100_000, dueDate: "2027-03-31" });
  });

  it.each(["en", "ar"] as const)("requires a classified bill and an undo before changing paid matches in %s", (lang) => {
    const t = dict(lang);
    const providerProps = { store: makeStore(), children: null };
    function render(statement: Statement) {
      return renderToStaticMarkup(
        createElement(Provider, providerProps, createElement(StatementSection, {
          today: "2027-03-01", lang, t, plans: [plan], data: { statements: [statement], eligible: [] },
        })),
      );
    }
    const unknown = render({ ...bill, fresh: 0 });
    expect(unknown).toContain(t.statementUnknown);
    expect(unknown).not.toContain(t.statementPay);
    expect(render(bill)).toContain(t.statementPay);
    const paid = render({ ...bill, payment: { linked: true, channelId: 2, transactionId: 18, requestId: "paid", date: "2027-04-02" } });
    expect(paid).toContain(t.statementUndo);
    expect(paid).not.toContain(t.statementEdit);
    expect(paid).not.toContain(t.statementDelete);
  });
});
