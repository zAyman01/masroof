import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DebtCard } from "@/components/daftar/DebtCard";
import { dict } from "@/lib/i18n";
import type { DebtReceiptDto, DebtScheduleDto, PersonalDebtDto } from "@/services/debts";

/** A debt of EGP 8,000 with EGP 1,200 repaid: EGP 6,800 is still owed. */
const debt = {
  id: 1,
  name: "Ahmed",
  originalAmount: 800_000,
  notes: "Borrowed for the phone",
  repayByDate: null,
  createdAt: 0,
  paidAmount: 120_000,
  remainingAmount: 680_000,
  settled: false,
  repayments: [
    {
      id: 5,
      transactionId: 9,
      amount: 120_000,
      date: "2027-01-10",
      categoryId: 2,
      categoryNameAr: "التسوق",
      categoryNameEn: "Shopping",
      spendingChannelId: 1,
      channelName: "Cash",
      merchantNorm: "ahmed",
      note: "",
    },
  ],
  schedule: null,
  receipts: [],
} satisfies PersonalDebtDto;

/** The EGP 8,000 borrowed from Ahmed, received in Cash: channel money, never income. */
const receipt: DebtReceiptDto = {
  transactionId: null,
  id: 3,
  debtId: 1,
  amount: 800_000,
  date: "2027-01-05",
  channelId: 1,
  channelName: "Cash",
  note: "From the bank",
  deleted: false,
  createdAt: 0,
};

/** The agreed schedule of the example: four EGP 1,500 dues and the final EGP 800. */
const schedule: DebtScheduleDto = {
  activatedOn: "2027-01-10",
  total: 680_000,
  unpaidAmount: 680_000,
  finishDate: "2027-05-15",
  nextDue: { dueDate: "2027-01-15", amount: 150_000 },
  overdue: false,
  flexible: false,
  rows: [
    { id: 1, sequence: 1, dueDate: "2027-01-15", plannedAmount: 150_000, paidAmount: 0, unpaidAmount: 150_000, status: "unpaid", waived: false, waivedOn: null, overdue: false },
    { id: 2, sequence: 2, dueDate: "2027-02-15", plannedAmount: 150_000, paidAmount: 0, unpaidAmount: 150_000, status: "unpaid", waived: false, waivedOn: null, overdue: false },
    { id: 3, sequence: 3, dueDate: "2027-03-15", plannedAmount: 150_000, paidAmount: 0, unpaidAmount: 150_000, status: "unpaid", waived: false, waivedOn: null, overdue: false },
    { id: 4, sequence: 4, dueDate: "2027-04-15", plannedAmount: 150_000, paidAmount: 0, unpaidAmount: 150_000, status: "unpaid", waived: false, waivedOn: null, overdue: false },
    { id: 5, sequence: 5, dueDate: "2027-05-15", plannedAmount: 80_000, paidAmount: 0, unpaidAmount: 80_000, status: "unpaid", waived: false, waivedOn: null, overdue: false },
  ],
};

/** Renders a debt card the way the Daftar does. */
function card(lang: "ar" | "en", over: Partial<PersonalDebtDto> = {}): string {
  return renderToStaticMarkup(
    createElement(DebtCard, {
      debt: { ...debt, ...over },
      t: dict(lang),
      lang,
      today: "2027-01-10",
      onPay: () => {},
      onLink: () => {},
      onUnlink: () => {},
      onSchedule: () => {},
      onWaive: () => {},
      onMatchDeposit: () => {},
      onConvertReceipt: () => {},
      onRecordReceipt: () => {},
      onEditReceipt: () => {},
      onDeleteReceipt: () => {},
      onRestoreReceipt: () => {},
      onSkipReceipt: () => {},
    }),
  );
}

describe("the debt card in both languages", () => {
  it("shows what it was owed for, what was paid and what is left", () => {
    const markup = card("en");
    expect(markup).toContain("Ahmed");
    expect(markup).toContain("8,000 EGP");
    expect(markup).toContain("1,200 EGP");
    expect(markup).toContain("6,800 EGP");
    expect(markup).toContain("Owed at first");
    expect(markup).toContain("Paid so far");
    expect(markup).toContain("Still to pay");
  });

  it("writes the Arabic figures and labels", () => {
    const markup = card("ar");
    expect(markup).toContain("٨٬٠٠٠ ج.م");
    expect(markup).toContain("١٬٢٠٠ ج.م");
    expect(markup).toContain("٦٬٨٠٠ ج.م");
    expect(markup).toContain("اللي كان عليك");
    expect(markup).toContain("اتدفع من ساعتها");
    expect(markup).toContain("لسه عليك");
  });

  it("shows the repayment history with its date, category and channel", () => {
    const markup = card("en");
    expect(markup).toContain("Repayments");
    expect(markup).toContain("<bdi>10 Jan 2027</bdi>");
    expect(markup).toContain("Shopping");
    expect(markup).toContain("Cash");
    expect(markup).toContain("Unlink");
  });

  it("invents no due date, no payment count and no progress strip", () => {
    const markup = card("en");
    // An undated debt has nothing to count and nothing to reserve: the card says so.
    expect(markup).toContain("Nothing is reserved for a debt without a date.");
    expect(markup).not.toContain("of 6 left");
    expect(markup).not.toContain("Last payment");
    expect(markup).not.toContain("Finish Line");
  });

  it("shows the note the user wrote", () => {
    expect(card("en")).toContain("Borrowed for the phone");
  });

  it("marks a debt that is paid off", () => {
    const markup = card("en", { remainingAmount: 0, settled: true, repayments: [] });
    expect(markup).toContain("Paid off");
    expect(markup).not.toContain(">Record a repayment<");
    expect(markup).not.toContain(">Link an expense<");
  });

  it("shows an overdue reminder in the collapsed debt summary", () => {
    const markup = card("en", { repayByDate: "2027-01-09" });
    const summary = markup.slice(0, markup.indexOf("</summary>"));
    expect(summary).toContain("Repay by");
    expect(summary).toContain(dict("en").debtDeadlineOverdue);
  });

  it("offers both ways to repay: record one, or link one", () => {
    const markup = card("en");
    expect(markup).toContain("Record a repayment");
    expect(markup).toContain("Link an expense");
  });

  it("asks for the person's name in Arabic, not for a plan name", () => {
    expect(dict("ar").debtErrName).toBe("اكتب اسم الشخص اللي عليك دين ليه.");
  });

  it("offers a schedule for a flexible debt", () => {
    const markup = card("en");
    expect(markup).toContain("Agree a schedule");
    expect(markup).not.toContain("Repayment schedule");
  });

  it("shows the borrowed-money receipt as channel money, not income", () => {
    const markup = card("en", { receipts: [receipt] });
    expect(markup).toContain("Borrowed money received");
    expect(markup).toContain("8,000 EGP");
    expect(markup).toContain("<bdi>5 Jan 2027</bdi>");
    expect(markup).toContain("Cash");
    expect(markup).toContain("From the bank");
    expect(markup).toContain("Borrowed money · not income");
    expect(markup).toContain("Edit");
    expect(markup).toContain("Delete");
    // It is not a repayment: the debt's own numbers stay what they were.
    expect(markup).toContain("6,800 EGP");
  });

  it("writes the Arabic receipt labels and figures", () => {
    const markup = card("ar", { receipts: [receipt] });
    expect(markup).toContain("فلوس مقترضة وصلت");
    expect(markup).toContain("٨٬٠٠٠ ج.م");
    expect(markup).toContain("فلوس مقترضة · مش دخل");
  });

  it("offers a whole deposit only without a live receipt and converts only linked receipts", () => {
    expect(card("en", {})).toContain("Use existing deposit");
    expect(card("en", { receipts: [receipt] })).not.toContain("Convert back to income");
    const matched = { ...receipt, transactionId: 44 };
    expect(card("en", { receipts: [matched] })).toContain("Convert back to income");
    expect(card("en", { receipts: [matched] })).not.toContain("Use existing deposit");
    expect(card("ar", { receipts: [matched] })).toContain("رجّعه دخل");
  });

  it("offers to record or skip, and keeps a deleted receipt for restore", () => {
    const empty = card("en");
    expect(empty).toContain("Record the receipt");
    expect(empty).toContain("Skip");

    const deleted = card("en", { receipts: [{ ...receipt, deleted: true }] });
    expect(deleted).toContain("Restore");
    expect(deleted).toContain("Deleted");
    expect(deleted).not.toContain("Borrowed money · not income");
  });

  it("lists every receipt with its date, amount, channel and status, one action set each", () => {
    const deleted = { ...receipt, id: 4, amount: 500_000, date: "2026-12-01", deleted: true };
    const markup = card("en", { receipts: [receipt, deleted] });

    // Both the live and the deleted receipt are dated and named in the history.
    expect(markup).toContain("Counts now");
    expect(markup).toContain("Deleted");
    expect(markup).toContain("8,000 EGP");
    expect(markup).toContain("5,000 EGP");
    expect(markup).toContain("<bdi>5 Jan 2027</bdi>");
    expect(markup).toContain("<bdi>1 Dec 2026</bdi>");
    expect(markup).toContain("Cash");
    // No receipt is shown twice: one edit/delete set for the live one, one restore for the deleted.
    expect(markup.match(/>Edit</g) ?? []).toHaveLength(1);
    expect(markup.match(/>Delete</g) ?? []).toHaveLength(1);
    expect(markup.match(/>Restore</g) ?? []).toHaveLength(1);
  });
});

describe("a scheduled debt", () => {
  it("shows its dated dues, the next one and the finish line", () => {
    const markup = card("en", { schedule });
    expect(markup).toContain("Repayment schedule");
    expect(markup).toContain("<bdi>15 Jan 2027</bdi>");
    expect(markup).toContain("<bdi>15 May 2027</bdi>");
    expect(markup).toContain("1,500 EGP");
    expect(markup).toContain("800 EGP");
    // The dues hold money back, so the card does not say that nothing is reserved.
    expect(markup).not.toContain("Nothing is reserved for a debt without a date.");
  });

  it("writes the Arabic dues and labels", () => {
    const markup = card("ar", { schedule });
    expect(markup).toContain("جدول السداد");
    expect(markup).toContain("١٬٥٠٠ ج.م");
    expect(markup).toContain("٨٠٠ ج.م");
  });

  it("marks a due that was missed", () => {
    const overdue = {
      ...schedule,
      overdue: true,
      nextDue: { dueDate: "2026-12-01", amount: 680_000 },
      rows: [{ ...schedule.rows[0]!, dueDate: "2026-12-01", plannedAmount: 680_000, unpaidAmount: 680_000, overdue: true }],
    };
    const markup = card("en", { schedule: overdue });
    expect(markup).toContain("Overdue");
  });

  it("keeps a waived date on the card and offers to remove the others", () => {
    const waived = {
      ...schedule,
      rows: [
        { ...schedule.rows[0]!, status: "waived" as const, waived: true, waivedOn: "2027-01-10", unpaidAmount: 0 },
        ...schedule.rows.slice(1),
      ],
    };
    const markup = card("en", { schedule: waived });
    expect(markup).toContain("Removed");
    expect(markup).toContain("Remove dates");
  });

  it("shows a debt whose every date was waived as flexible again", () => {
    const flexible = {
      ...schedule,
      flexible: true,
      nextDue: null,
      rows: schedule.rows.map((row) => ({ ...row, status: "waived" as const, waived: true, waivedOn: "2027-01-10", unpaidAmount: 0 })),
    };
    const markup = card("en", { schedule: flexible });
    expect(markup).toContain("Nothing is reserved for a debt without a date.");
    expect(markup).toContain("Agree a schedule");
  });
});
