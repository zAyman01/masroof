import { egpTextToPiasters } from "./drafts";
import type { DictKey } from "./i18n";

/**
 * The values the correction sheet collects for a linked installment payment.
 *
 * The amount is the EGP text the user typed; the date decides the Pay Cycle the payment counts in;
 * the category is the one the payment carries.
 */
export type InstallmentEditValues = {
  amount: string;
  date: string;
  categoryKey: string;
};

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day: the API refuses an impossible one like 2027-02-30. */
function isRealDate(value: string): boolean {
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * What is wrong with the values the user typed, as a dictionary key, or null when they are fine.
 *
 * The amount has to be a positive number of pounds; the date has to be a real day. Whether the
 * amount still fits the installment the payment pays is the server's answer, not this one's.
 */
export function installmentEditProblem(values: InstallmentEditValues): DictKey | null {
  if (egpTextToPiasters(values.amount) === null) return "ledgerEditErrAmount";
  if (!isRealDate(values.date)) return "ledgerEditErrDate";
  return null;
}

/**
 * The dictionary key that explains a refused change.
 *
 * The API answers 400 when the change does not fit the installment it pays, and 409 when it would
 * leave a Spending Channel in the red. Both are told apart here so the message is in the user's
 * language.
 */
export function installmentEditErrorKey(error: unknown): DictKey {
  const status = (error as { status?: number })?.status;
  const code = (error as { data?: { code?: string } })?.data?.code;
  if (status === 409 && code === "insufficient_channel_funds") return "ledgerEditChannelRejected";
  if (status === 409) return "ledgerEditConflict";
  if (status === 400) return "ledgerEditRefused";
  return "ledgerEditFailed";
}
