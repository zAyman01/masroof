import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DebtCard } from "@/components/daftar/DebtCard";
import { dict } from "@/lib/i18n";
import type { PersonalDebtDto } from "@/services/debts";

/** A debt of EGP 8,000 with EGP 1,200 repaid: EGP 6,800 is still owed. */
const debt = {
  id: 1,
  name: "Ahmed",
  originalAmount: 800_000,
  notes: "Borrowed for the phone",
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
} satisfies PersonalDebtDto;

/** Renders a debt card the way the Daftar does. */
function card(lang: "ar" | "en", over: Partial<PersonalDebtDto> = {}): string {
  return renderToStaticMarkup(
    createElement(DebtCard, {
      debt: { ...debt, ...over },
      t: dict(lang),
      lang,
      onPay: () => {},
      onLink: () => {},
      onUnlink: () => {},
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
  });

  it("offers both ways to repay: record one, or link one", () => {
    const markup = card("en");
    expect(markup).toContain("Record a repayment");
    expect(markup).toContain("Link an expense");
  });

  it("asks for the person's name in Arabic, not for a plan name", () => {
    expect(dict("ar").debtErrName).toBe("اكتب اسم الشخص اللي عليك دين ليه.");
  });
});
