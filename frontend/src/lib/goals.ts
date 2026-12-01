import type { Piasters } from "@masroof/domain/types";

/** saved / target as a whole percent, floored, clamped to 0..100 (100 when target is 0). */
export function progressPct(saved: Piasters, target: Piasters): number {
  if (target <= 0) return 100;
  return Math.max(0, Math.min(100, Math.floor((saved * 100) / target)));
}

/** Months to reach the target at the monthly contribution: ceil(gap / monthly); null without one. */
export function monthsToTarget(target: Piasters, saved: Piasters, monthly: Piasters): number | null {
  const gap = Math.max(0, target - saved);
  if (gap === 0) return 0;
  if (monthly <= 0) return null;
  return Math.floor((gap - 1) / monthly) + 1;
}
