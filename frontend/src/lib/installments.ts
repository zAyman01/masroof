import type { DictKey, Lang } from "./i18n";
import { addMonthsClamped, applyScheduleChange, equalSchedule, scheduleTotal } from "@masroof/domain/installments";
import { egpTextToPiasters } from "./drafts";
import type { Piasters } from "@masroof/domain/types";

/**
 * One payment of the schedule being entered or edited: its date, its amount, and the stored row
 * it keeps when the plan already exists.
 */
export type ScheduleDraft = {
  id?: number;
  dueDate: string;
  /** The amount in piasters. */
  amount: number;
};

/** The user's changes to the schedule, by payment index. */
export type ScheduleOverrides = Record<number, { amount?: number; dueDate?: string }>;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar date, so a cleared or half-typed date never reaches the schedule. */
export function isScheduleDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

/** The equal rows a plan starts from: one per remaining payment, each for the regular amount. */
export function equalDrafts(nextDueDate: string, count: number, amount: number, anchorDay?: number): ScheduleDraft[] {
  if (count < 1 || !isScheduleDate(nextDueDate)) return [];
  return equalSchedule(nextDueDate, count, amount, anchorDay).map((row) => ({
    dueDate: row.dueDate,
    amount: row.plannedAmount,
  }));
}

/**
 * The rows the schedule starts from: the equal ones for a new plan, or the plan's own unpaid
 * payments for an edit.
 *
 * The saved dates keep their gaps while the first payment stays where it was. Once it moves, every
 * date follows the new anchor, monthly, and the saved rows keep their identity and their amounts.
 */
export function planBase(
  nextDueDate: string,
  count: number,
  amount: number,
  anchorDay: number,
  stored: ScheduleDraft[] = [],
): ScheduleDraft[] {
  if (count < 1 || !isScheduleDate(nextDueDate)) return [];
  if (stored.length === 0) return equalDrafts(nextDueDate, count, amount, anchorDay);
  const kept = stored.slice(0, count);
  const moved = kept[0]?.dueDate !== nextDueDate;
  const rows: ScheduleDraft[] = [];
  for (let index = 0; index < count; index += 1) {
    const saved = kept[index];
    let dueDate: string;
    if (moved) {
      // The first payment moved: every date follows the new anchor, monthly.
      dueDate = addMonthsClamped(nextDueDate, index, anchorDay);
    } else if (saved) {
      // The saved dates keep their gaps.
      dueDate = saved.dueDate;
    } else {
      // A payment added after the last one.
      const last = kept[kept.length - 1];
      dueDate = last ? addMonthsClamped(last.dueDate, 1 + index - kept.length, anchorDay) : nextDueDate;
    }
    rows.push({ ...(saved ? { id: saved.id } : {}), dueDate, amount });
  }
  return rows;
}

/** The changes that keep a plan's own saved amounts. */
export function storedOverrides(stored: ScheduleDraft[], monthlyAmount: number): ScheduleOverrides {
  const overrides: ScheduleOverrides = {};
  stored.forEach((row, index) => {
    if (row.amount !== monthlyAmount) overrides[index] = { amount: row.amount };
  });
  return overrides;
}

/** The rows with one change applied: one payment, or from that payment to the end. */
export function applyDraftChange(
  drafts: ScheduleDraft[],
  change: { index: number; scope: "one" | "from"; amount: number },
): ScheduleDraft[] {
  const entries = drafts.map((draft) => ({ dueDate: draft.dueDate, plannedAmount: draft.amount }));
  return applyScheduleChange(entries, { index: change.index, scope: change.scope, plannedAmount: change.amount }).map(
    (row, index) => ({
      ...drafts[index]!,
      dueDate: row.dueDate,
      amount: row.plannedAmount,
    }),
  );
}

/** The payments of the schedule: the rows with the user's changes on top. */
export function draftRows(base: ScheduleDraft[], overrides: ScheduleOverrides): ScheduleDraft[] {
  return base.map((row, index) => {
    return overrides[index] ? { ...row, ...overrides[index] } : row;
  });
}

/** The changes that turn `rows` into something else than `base`. */
export function draftOverrides(base: ScheduleDraft[], rows: ScheduleDraft[]): ScheduleOverrides {
  const overrides: ScheduleOverrides = {};
  rows.forEach((row, index) => {
    const original = base[index];
    if (!original) return;
    if (row.amount !== original.amount) overrides[index] = { amount: row.amount };
    if (row.dueDate !== original.dueDate) overrides[index] = { ...overrides[index], dueDate: row.dueDate };
  });
  return overrides;
}

/** True when the payment is not the one the editor started with. */
export function draftChanged(draft: ScheduleDraft, loaded: ScheduleDraft | undefined): boolean {
  if (!loaded) return true;
  return draft.dueDate !== loaded.dueDate || draft.amount !== loaded.amount;
}

/** The sum of a schedule. */
export function draftTotal(drafts: ScheduleDraft[]): number {
  return scheduleTotal(drafts.map((draft) => ({ dueDate: draft.dueDate, plannedAmount: draft.amount })));
}

/**
 * The slice of the progress strip to draw. Up to ten boxes fit one row; a longer
 * plan shows ten boxes around the next unpaid installment (keeping four recent
 * checks in view, and filling the row at either end), expandable to the whole plan.
 */
export function progressWindow(total: number, paid: number, options: { expanded?: boolean } = {}): { start: number; count: number; long: boolean } {
  const count = options.expanded ? total : Math.min(total, 10);
  const start = Math.max(0, Math.min(paid - 4, total - count));
  return { start, count, long: total > 10 };
}

/**
 * A date with a named month, in the language's script but with Latin digits:
 * `12 أبريل 2027` / `12 Apr 2027`. UTC keeps the calendar day stable everywhere.
 */
export function namedDate(date: string, lang: Lang): string {
  const match = DATE.exec(date);
  if (!match) return date;
  const value = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: lang === "ar" ? "long" : "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(value);
}

/** The row status as a dictionary key. */
export function rowStatusKey(status: "unpaid" | "partially_paid" | "settled"): DictKey {
  if (status === "settled") return "daftarSettled";
  return status === "partially_paid" ? "daftarPartial" : "daftarUnpaid";
}

/**
 * The payment amount the user typed: the piasters it means, and whether it is more than the row
 * still owes. A payment never spills into another installment, so an amount above the remainder
 * is refused instead of being trimmed.
 */
export function paymentAmount(text: string, unpaid: Piasters): { piasters: Piasters | null; over: boolean } {
  const piasters = egpTextToPiasters(text);
  if (piasters === null) return { piasters: null, over: false };
  return { piasters, over: piasters > unpaid };
}

/**
 * Whether a plan action may be confirmed: paying a plan off, cancelling it, restoring it or
 * deleting it.
 */
export type PlanActionGate = {
  /** Something is already running: the action waits for it. */
  busy: boolean;
  /** The preview the user was shown loaded and did not fail. */
  previewReady: boolean;
  /** The preview still answers what the sheet shows now. */
  previewCurrent: boolean;
  /** A linked expense dated in the future blocks the cancellation. */
  blocked: boolean;
  /** The action needs a preview at all: deleting a plan does not. */
  needsPreview: boolean;
};

/**
 * Whether the Confirm button of a plan action may be pressed.
 *
 * The action needs a preview that loaded, did not fail and still answers what the sheet shows: a
 * stale preview never confirms, and nothing else may be running while it does.
 */
export function planActionReady(gate: PlanActionGate): boolean {
  if (gate.busy) return false;
  if (gate.blocked) return false;
  if (!gate.needsPreview) return true;
  return gate.previewReady && gate.previewCurrent;
}

/**
 * Whether a settle preview still answers the terms the sheet shows: the same plan, the same date
 * and the same category. A date or a category the user changed afterwards leaves it stale.
 */
export function settlePreviewMatches(
  preview: { planId?: number; date?: string; categoryId?: number } | undefined,
  terms: { planId: number; date: string; categoryId?: number },
): boolean {
  if (!preview) return false;
  if (preview.planId !== terms.planId) return false;
  if (preview.date !== terms.date) return false;
  return preview.categoryId === terms.categoryId;
}

/**
 * Whether a settle preview still describes the payment the sheet would make.
 *
 * The preview says which date it was asked about, so a preview left over from another date is
 * never mistaken for the current one.
 */
export function settlePreviewIsCurrent(
  preview: { date?: string } | undefined,
  terms: { date: string },
): boolean {
  return preview !== undefined && preview.date === terms.date;
}
