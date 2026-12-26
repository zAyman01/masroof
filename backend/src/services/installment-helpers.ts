import type { Piasters } from "@masroof/domain/types";
import { isRealDate } from "../lib/today";
import { InstallmentValidationError } from "./installment-errors";

/** The count of payments made before tracking: absent leaves it alone, blank means unknown. */
export function optionalCount(value: number | null | undefined): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Number.isInteger(value) || value < 0) throw new InstallmentValidationError("count must be zero or more");
  return value;
}

/** An optional fact: absent leaves it alone, blank means unknown. */
export function optionalText(value: string | null | undefined, max: number): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") return null;
  if (trimmed.length > max) throw new InstallmentValidationError("this text is too long");
  return trimmed;
}

/** An optional amount: absent leaves it alone, blank means unknown. */
export function optionalAmount(value: Piasters | null | undefined): Piasters | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Number.isSafeInteger(value) || value < 0) throw new InstallmentValidationError("amount must be zero or more");
  return value;
}

/** An optional date: absent leaves it alone, blank means unknown. */
export function optionalDate(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value.trim() === "") return null;
  if (!isRealDate(value)) throw new InstallmentValidationError("date must be a real YYYY-MM-DD date");
  return value;
}
