/**
 * Scoring for `pnpm eval:detectors`. Pure, so it is unit-tested (tests/detector-score.test.ts).
 *
 * A finding is identified by `type:seriesKey` (its key minus the trailing cycle start), so a
 * planted pattern counts as found whichever cycle the detector anchors it to.
 */
import type { DetectorType } from "@masroof/domain/finding";

export const DETECTOR_TYPES: readonly DetectorType[] = [
  "FixedDrift",
  "PriceIncrease",
  "PaydayFrontLoading",
  "CommitmentRatio",
  "SmallPurchaseCluster",
  "CategoryTrend",
  "BurnRate",
];

/**
 * The patterns planted in Karim's seed ledger (SPEC §12, src/db/seed-data.ts), one per detector.
 * SPEC §12 also lists "second subscription, recurring unreviewed"; that is not a Pattern Coach
 * finding (Task 3 ruling), so it is not scored here.
 */
export const KARIM_EXPECTED: readonly string[] = [
  "FixedDrift:electricity",
  "PriceIncrease:shahid",
  "PaydayFrontLoading:variable",
  "CommitmentRatio:fixed",
  "SmallPurchaseCluster:small",
  "CategoryTrend:eating_out",
  "BurnRate:pace",
];

/** `FixedDrift:electricity:2026-05-18` -> `FixedDrift:electricity`. */
export function seriesId(findingKey: string): string {
  const i = findingKey.lastIndexOf(":");
  return i < 0 ? findingKey : findingKey.slice(0, i);
}

const typeOf = (id: string) => id.slice(0, id.indexOf(":") < 0 ? id.length : id.indexOf(":"));

export type Counts = { tp: number; fp: number; fn: number };
export type Score = Record<DetectorType, Counts>;

export function emptyScore(): Score {
  return Object.fromEntries(DETECTOR_TYPES.map((t) => [t, { tp: 0, fp: 0, fn: 0 }])) as Score;
}

/**
 * Adds one scenario to `score` (mutates and returns it). `expected` and `got` are series ids
 * (`type:seriesKey`); duplicates in `got` count once.
 */
export function scoreScenario(score: Score, expected: readonly string[], got: readonly string[]): Score {
  const want = new Set(expected);
  const have = new Set(got);
  for (const id of have) {
    const c = score[typeOf(id) as DetectorType];
    if (!c) throw new Error(`unknown detector in finding ${id}`);
    if (want.has(id)) c.tp++;
    else c.fp++;
  }
  for (const id of want) if (!have.has(id)) score[typeOf(id) as DetectorType].fn++;
  return score;
}

export function sumCounts(score: Score): Counts {
  return Object.values(score).reduce((a, c) => ({ tp: a.tp + c.tp, fp: a.fp + c.fp, fn: a.fn + c.fn }), { tp: 0, fp: 0, fn: 0 });
}

/** tp / (tp + fp); `null` when the detector never fired. */
export const precision = (c: Counts): number | null => (c.tp + c.fp === 0 ? null : c.tp / (c.tp + c.fp));
/** tp / (tp + fn); `null` when nothing was expected. */
export const recall = (c: Counts): number | null => (c.tp + c.fn === 0 ? null : c.tp / (c.tp + c.fn));

export const fmt = (x: number | null): string => (x === null ? "n/a" : `${(100 * x).toFixed(1)}%`);
