import { CONFIG, type Config } from "./config";
import type { Finding } from "./finding";

/** Not-helpful vote counts by finding type; absent types count as 0. */
export type Feedback = Readonly<Record<string, number | undefined>>;

/**
 * SPEC §9 ranking. score = impact x weight(confidence) x notHelpfulDecay^votes(type), highest first.
 * Findings with no impact sort after all findings with one. Ties, and the impact-less group, keep
 * input order (the detector registry order). Returns a new array.
 */
export function rank(findings: Finding[], feedback: Feedback, cfg: Config["ranking"] = CONFIG.ranking): Finding[] {
  const score = (f: Finding): number =>
    (f.impact ?? 0) *
    (f.confidence === "high" ? cfg.highWeight : cfg.mediumWeight) *
    cfg.notHelpfulDecay ** (feedback[f.type] ?? 0);
  return findings
    .map((f, i) => ({ f, i, hasImpact: f.impact !== null, score: score(f) }))
    .sort((a, b) => Number(b.hasImpact) - Number(a.hasImpact) || (a.hasImpact ? b.score - a.score : 0) || a.i - b.i)
    .map((x) => x.f);
}
