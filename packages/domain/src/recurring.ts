import { CONFIG, type Config } from "./config";
import { divRoundHalfUp } from "./money";
import type { LedgerSnapshot } from "./snapshot";
import type { Piasters, Txn } from "./types";

export type RecurringSeries = {
  seriesKey: string;
  merchantNorm: string;
  /** Charge amounts, chronological. */
  amounts: Piasters[];
  lastAmount: Piasters;
  /** Latest vs the median of earlier charges, percent to one decimal; null when equal. */
  priceChangePct: number | null;
  /** Txn ids of the charges, chronological. */
  evidenceIds: number[];
};

const MS_PER_DAY = 86_400_000;
/** Float guard for threshold comparisons on exact-boundary values (e.g. exactly 10%). */
const EPS = 1e-9;

const dayNumber = (date: string): number => Math.round(Date.parse(`${date}T00:00:00Z`) / MS_PER_DAY);

/** Twice the median, so even-length medians stay integer. */
export function doubleMedian(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] * 2 : s[mid - 1] + s[mid];
}

/**
 * Monthly subscription/bill detection (SPEC §8). Groups all expenses (past + current cycles)
 * by `merchantNorm` (empty skipped). A merchant is a series only when ALL of its charges, in
 * date order, qualify: at least `minCharges`, EVERY consecutive gap within
 * [minGapDays, maxGapDays] (no partial runs: one bad gap disqualifies the merchant), every
 * charge except the latest within `amountTolerance` of the median of the earlier charges, and
 * the latest within `maxLatestStep` of that median (the step is the price change).
 * Output is sorted by seriesKey.
 */
export function detectRecurring(s: LedgerSnapshot, cfg: Config["recurring"] = CONFIG.recurring): RecurringSeries[] {
  const byMerchant = new Map<string, Txn[]>();
  for (const t of [...s.past.flatMap((c) => c.txns), ...s.current.txns]) {
    if (t.type !== "expense" || !t.merchantNorm) continue;
    const list = byMerchant.get(t.merchantNorm);
    if (list) list.push(t);
    else byMerchant.set(t.merchantNorm, [t]);
  }

  const out: RecurringSeries[] = [];
  for (const [merchantNorm, list] of byMerchant) {
    if (list.length < cfg.minCharges) continue;
    const charges = [...list].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);

    let gapsOk = true;
    for (let i = 1; i < charges.length && gapsOk; i++) {
      const gap = dayNumber(charges[i].date) - dayNumber(charges[i - 1].date);
      gapsOk = gap >= cfg.minGapDays && gap <= cfg.maxGapDays;
    }
    if (!gapsOk) continue;

    const amounts = charges.map((t) => t.amount);
    const last = amounts[amounts.length - 1];
    const earlier = amounts.slice(0, -1);
    const med2 = doubleMedian(earlier); // 2 x median
    if (med2 <= 0) continue;
    // |a - median| <= tol x median  <=>  |2a - med2| <= tol x med2
    const within = (a: number, tol: number) => Math.abs(2 * a - med2) <= tol * med2 + EPS;
    if (!earlier.every((a) => within(a, cfg.amountTolerance)) || !within(last, cfg.maxLatestStep)) continue;

    let priceChangePct: number | null = null;
    if (2 * last !== med2) {
      const tenths = divRoundHalfUp(Math.abs(2 * last - med2) * 1000, med2);
      priceChangePct = (2 * last > med2 ? tenths : -tenths) / 10 + 0; // + 0 folds -0 to 0
    }
    out.push({
      seriesKey: merchantNorm,
      merchantNorm,
      amounts,
      lastAmount: last,
      priceChangePct,
      evidenceIds: charges.map((t) => t.id),
    });
  }
  return out.sort((a, b) => (a.seriesKey < b.seriesKey ? -1 : a.seriesKey > b.seriesKey ? 1 : 0));
}
