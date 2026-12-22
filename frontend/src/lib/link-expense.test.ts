import { describe, expect, it } from "vitest";
import { encodeCursor, expenseCategoryName, expenseChannelName, linkableQuery, remainingAfterLink } from "./link-expense";
import type { LinkableExpenseDto } from "@/services/installments";

const expense: LinkableExpenseDto = {
  id: 12,
  date: "2027-01-15",
  amount: 90_000,
  categoryId: 9,
  categoryNameAr: "التسوق",
  categoryNameEn: "Shopping",
  spendingChannelId: 1,
  channelName: "Cash",
  merchantNorm: "phone shop",
  note: "",
  fits: true,
};

describe("the link picker", () => {
  it("asks for the whole list while the filters are empty", () => {
    expect(linkableQuery({ planId: 3, rowId: 5 })).toEqual({ planId: 3, rowId: 5 });
  });

  it("keeps the filters the user set and trims the search", () => {
    expect(
      linkableQuery({ planId: 3, rowId: 5, search: "  phone  ", categoryId: 9, channelId: "unassigned" }),
    ).toEqual({ planId: 3, rowId: 5, search: "phone", categoryId: 9, channelId: "unassigned" });
  });

  it("leaves a blank search out", () => {
    expect(linkableQuery({ planId: 3, search: "   " })).toEqual({ planId: 3 });
  });

  it("names the category in the reader's language", () => {
    expect(expenseCategoryName(expense, "en")).toBe("Shopping");
    expect(expenseCategoryName(expense, "ar")).toBe("التسوق");
  });

  it("keeps an Unassigned expense in the list", () => {
    expect(expenseChannelName(expense, "Unassigned")).toBe("Cash");
    expect(expenseChannelName({ ...expense, channelName: null, spendingChannelId: null }, "Unassigned")).toBe("Unassigned");
    expect(expenseChannelName({ ...expense, channelName: null, spendingChannelId: null }, "غير محدد")).toBe("غير محدد");
  });

  it("carries the page cursor to the next read", () => {
    const cursor = { date: "2027-01-15", id: 42 };
    expect(linkableQuery({ planId: 3, cursor })).toEqual({ planId: 3, cursor });
    expect(encodeCursor(cursor)).toBe("2027-01-15|42");
  });

  it("leaves what the row still owes after the whole expense is applied", () => {
    // The whole expense applies to the row: what is left is what the row still owes.
    expect(remainingAfterLink(150_000, 90_000)).toBe(60_000);
    expect(remainingAfterLink(150_000, 150_000)).toBe(0);
    // A bigger expense never leaves a negative remainder.
    expect(remainingAfterLink(60_000, 90_000)).toBe(0);
  });
});
