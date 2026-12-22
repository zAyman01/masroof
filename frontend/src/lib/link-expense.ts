import type { Lang } from "./i18n";
import type { LinkableCursor, LinkableExpenseDto } from "@/services/installments";

/**
 * What the picker asks the API for: the row the expense would pay, the filters the user set, and
 * the page.
 */
export type LinkableQuery = {
  planId: number;
  rowId?: number;
  search?: string;
  categoryId?: number;
  channelId?: number | "unassigned";
  /** The page: the rows older than this one. */
  cursor?: LinkableCursor;
};

/**
 * The query the picker asks for. The filters the user left empty are left out, so the API reads
 * the whole list, and the search is trimmed so a stray space does not hide every expense.
 */
export function linkableQuery(input: LinkableQuery): LinkableQuery {
  const search = input.search?.trim() ?? "";
  return {
    planId: input.planId,
    ...(input.rowId === undefined ? {} : { rowId: input.rowId }),
    ...(search === "" ? {} : { search }),
    ...(input.categoryId === undefined ? {} : { categoryId: input.categoryId }),
    ...(input.channelId === undefined ? {} : { channelId: input.channelId }),
    ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
  };
}

/** The page cursor, as the API reads it: `<date>|<id>`. */
export function encodeCursor(cursor: LinkableCursor): string {
  return `${cursor.date}|${cursor.id}`;
}

/** The category of an expense, in the reader's language. */
export function expenseCategoryName(expense: LinkableExpenseDto, lang: Lang): string {
  return lang === "ar" ? expense.categoryNameAr : expense.categoryNameEn;
}

/**
 * The channel an expense spent from, as the picker shows it: the channel's name, or the Unassigned
 * label when the expense has no channel. An Unassigned expense stays in the list.
 */
export function expenseChannelName(expense: LinkableExpenseDto, unassigned: string): string {
  return expense.channelName ?? unassigned;
}

/**
 * What the row still owes after the expense is applied to it: the whole expense settles the row as
 * far as it goes, and the rest of what the row planned stays reserved.
 */
export function remainingAfterLink(unpaid: number, amount: number): number {
  return Math.max(0, unpaid - amount);
}
