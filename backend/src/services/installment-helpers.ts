import { InstallmentValidationError } from "./installments";

export function optionalCount(value: number | null | undefined): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Number.isInteger(value) || value < 0) throw new InstallmentValidationError("count must be zero or more");
  return value;
}
