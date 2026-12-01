/** Scoring for `pnpm eval:voice`. Pure, so it is unit-tested (tests/voice-score.test.ts). */

export type Expected = { amount: number; categoryKey: string };
/** amount in piasters, as drafts carry it. */
export type Got = { amount: number; categoryKey: string };

export type CaseScore = {
  countOk: boolean;
  expectedItems: number;
  amountHits: number;
  categoryHits: number;
};

/**
 * Compare one case. `expected` amounts are EGP, `got` amounts are piasters.
 * Amount hits: expected items whose amount appears in `got` (each draft used once).
 * Category hits: expected items with a draft of the same amount and category (each draft used once).
 */
export function scoreCase(expected: Expected[], got: Got[]): CaseScore {
  const take = (pool: Got[], pred: (g: Got) => boolean): boolean => {
    const i = pool.findIndex(pred);
    if (i < 0) return false;
    pool.splice(i, 1);
    return true;
  };
  const amountPool = [...got];
  const categoryPool = [...got];
  let amountHits = 0;
  let categoryHits = 0;
  for (const e of expected) {
    const piasters = e.amount * 100;
    if (take(amountPool, (g) => g.amount === piasters)) amountHits++;
    if (take(categoryPool, (g) => g.amount === piasters && g.categoryKey === e.categoryKey)) categoryHits++;
  }
  return { countOk: got.length === expected.length, expectedItems: expected.length, amountHits, categoryHits };
}

export type Totals = { cases: number; countOk: number; items: number; amountHits: number; categoryHits: number };

export function totals(scores: CaseScore[]): Totals {
  return {
    cases: scores.length,
    countOk: scores.filter((s) => s.countOk).length,
    items: scores.reduce((n, s) => n + s.expectedItems, 0),
    amountHits: scores.reduce((n, s) => n + s.amountHits, 0),
    categoryHits: scores.reduce((n, s) => n + s.categoryHits, 0),
  };
}

export function pct(n: number, d: number): string {
  return d === 0 ? "n/a" : `${((100 * n) / d).toFixed(1)}%`;
}
