import type { MovePaymentBody, MovePreviewDto } from "@/services/installments";
import { egpTextToPiasters, piastersToEgpText } from "./drafts";
import type { DictKey } from "./i18n";

/**
 * The rules of moving one Fixed Cost into an installment plan.
 *
 * They live here, apart from the sheet, because they are the gates the user runs into: what the
 * form still needs, how the current-cycle due is settled, and whether the move may be confirmed at
 * all. The sheet reads them; the tests check them.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COUNT_RE = /^\d{1,3}$/;
const MAX_PAYMENTS = 600;

/** How the current-cycle due is settled. */
export type MoveDueChoice = "none" | "link" | "record";

/** What the user has filled in. */
export type MoveCostForm = {
  name: string;
  /** The plan's category; null when none is picked. */
  categoryId: number | null;
  /** The regular amount, as EGP text. */
  amountText: string;
  /** The first due date, as YYYY-MM-DD. */
  nextDueDate: string;
  /** The payments left, as typed. */
  countText: string;
  choice: MoveDueChoice;
  /** The expense the user picked to settle the due; null when none is picked. */
  linkId: number | null;
  /** The amount of the payment to record, as EGP text. Blank means the whole due. */
  recordAmountText: string;
  /** The date of the payment to record, as YYYY-MM-DD. Blank means the due's own date. */
  recordDate: string;
  /** The channel the recorded payment is charged on. */
  channelId: number | null;
};

/** The plan's own terms: what the preview asks for. */
export type MoveCostPlan = {
  name: string;
  categoryId: number;
  monthlyAmount: string;
  nextDueDate: string;
  paymentsRemaining: number;
};

/** What can be wrong with the form. */
export type MoveCostErrorKey = "name" | "category" | "amount" | "date" | "count" | "record" | "recordDate" | "link";

export type MoveCostGates = {
  /** The plan's own terms; null while the form is not ready for a preview. */
  plan: MoveCostPlan | null;
  /** The payment the user chose, when the API would take it. */
  payment: MovePaymentBody | null;
  errors: Partial<Record<MoveCostErrorKey, DictKey>>;
  hasErrors: boolean;
  /** The amount and the date of the payment to record, as the sheet shows them. */
  recordAmount: string;
  recordDate: string;
};

/**
 * The plan's own terms, or null while the form is not ready for a preview.
 *
 * The dates and the count of the payments left are the user's to confirm: they start empty and are
 * required. The payment is not part of this: the plan's terms do not change when the user types
 * what he paid, so the preview of the terms stays the same and the payment controls stay on screen.
 */
export function moveCostPlan(
  form: Pick<MoveCostForm, "name" | "categoryId" | "amountText" | "nextDueDate" | "countText">,
): MoveCostPlan | null {
  const amount = egpTextToPiasters(form.amountText);
  const count = COUNT_RE.test(form.countText) ? Number(form.countText) : 0;
  if (!form.name.trim() || form.categoryId === null) return null;
  if (amount === null || amount <= 0) return null;
  if (!DATE_RE.test(form.nextDueDate)) return null;
  if (count < 1 || count > MAX_PAYMENTS) return null;
  return {
    name: form.name.trim(),
    categoryId: form.categoryId,
    monthlyAmount: piastersToEgpText(amount),
    nextDueDate: form.nextDueDate,
    paymentsRemaining: count,
  };
}

/**
 * The gates of the form: the plan's terms, the payment the user chose, and what is still wrong.
 *
 * The current-cycle due comes from the preview of the plan's own terms, so it stays on screen
 * while the user types the payment: the payment only changes what the move does, not what is due.
 */
export function moveCostGates(form: MoveCostForm, context: { today: string; base: MovePreviewDto | null }): MoveCostGates {
  const { today, base } = context;
  const plan = moveCostPlan(form);
  const due = base?.currentDue ?? null;
  const linkable = base?.linkable ?? [];
  const selected = form.linkId === null ? null : linkable.find((expense) => expense.id === form.linkId) ?? null;
  const amount = egpTextToPiasters(form.amountText);
  // The payment of a due that is already behind follows the due's own date; a due that is still
  // ahead is paid today.
  const recordDate = form.recordDate || (form.nextDueDate && form.nextDueDate <= today ? form.nextDueDate : today);
  const recordAmount =
    form.recordAmountText.trim() === "" ? (amount === null ? "" : piastersToEgpText(amount)) : form.recordAmountText;

  const errors: Partial<Record<MoveCostErrorKey, DictKey>> = {};
  if (!form.name.trim()) errors.name = "moveErrName";
  if (form.categoryId === null) errors.category = "moveErrCategory";
  if (amount === null || amount <= 0) errors.amount = "moveErrAmount";
  if (!DATE_RE.test(form.nextDueDate)) errors.date = "moveErrDate";
  const count = COUNT_RE.test(form.countText) ? Number(form.countText) : 0;
  if (count < 1 || count > MAX_PAYMENTS) errors.count = "moveErrCount";

  let payment: MovePaymentBody | null = null;
  if (form.choice === "link") {
    // The expense has to be picked and it has to fit: a link that does not fit is refused.
    if (!selected || !selected.fits) errors.link = "moveErrLinkPick";
    else payment = { mode: "link", transactionId: selected.id };
  } else if (form.choice === "record") {
    const value = egpTextToPiasters(recordAmount);
    if (value === null || value <= 0) errors.record = "moveErrAmount";
    else if (due && value > due.unpaid) errors.record = "moveErrRecordTooBig";
    if (!DATE_RE.test(recordDate)) errors.recordDate = "moveErrDate";
    else if (recordDate > today) errors.recordDate = "daftarFuturePayment";
    else if (base && recordDate < base.cycle.start) errors.recordDate = "moveErrRecordDate";
    if (!errors.record && !errors.recordDate) {
      payment = {
        mode: "record",
        amount: recordAmount.replace(/\s+/g, ""),
        date: recordDate,
        spendingChannelId: form.channelId,
      };
    }
  }

  return {
    plan,
    payment,
    errors,
    hasErrors: Object.keys(errors).length > 0,
    recordAmount,
    recordDate,
  };
}

/** What the previews are doing, and whether the move is on its way. */
export type MoveCostPreviewState = {
  /** The preview of the plan's own terms. */
  base: MovePreviewDto | null;
  /** The preview of the whole move, when there is a payment. */
  final: MovePreviewDto | null;
  /** A preview request was refused. */
  failed: boolean;
  /** A preview request is still running. */
  busy: boolean;
  /** The move is being sent. */
  saving: boolean;
};

/**
 * Whether the move may be confirmed.
 *
 * Only a preview that is on screen, successful and in step with the form counts: a preview that
 * belongs to an earlier form, one that was refused, or one that is still on its way is not enough.
 */
export function moveCostCanConfirm(gates: MoveCostGates, state: MoveCostPreviewState): boolean {
  if (gates.hasErrors) return false;
  if (state.base === null) return false;
  if (state.failed || state.busy || state.saving) return false;
  if (gates.payment !== null && state.final === null) return false;
  return true;
}
