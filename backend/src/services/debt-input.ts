import { isRealDate } from "../lib/today";
import { DebtValidationError } from "./debt-state";

const MAX_NOTES = 500;

export function debtNotes(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length > MAX_NOTES) throw new DebtValidationError("this note is too long");
  return trimmed;
}

export function debtRepayByDate(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (!isRealDate(trimmed)) throw new DebtValidationError("the repay-by date must be a real date");
  return trimmed;
}
