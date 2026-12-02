/**
 * Detector eval: offline precision/recall of the Pattern Coach detectors against the seed ledgers.
 * No network and no API key; each scenario runs in a fresh in-memory database.
 *
 *   pnpm eval:detectors
 *
 * Scenarios, each at every date in TODAYS (fixed, so the output is deterministic):
 *   - karim:      6 completed cycles with one planted pattern per detector -> KARIM_EXPECTED
 *   - control:    flat, healthy spending -> no findings
 *   - karim-2cyc: Karim cut to 2 completed cycles -> suppressed, no findings
 */
import { getDb, migrate } from "../src/db/client";
import { generateControl, generateKarim, loadLedger, type SeedLedger } from "../src/db/seed-data";
import { runDetectors } from "@masroof/domain/detectors";
import type { LedgerSnapshot } from "@masroof/domain/snapshot";
import { buildSnapshot } from "../src/services/ledger";
import { DETECTOR_TYPES, emptyScore, fmt, KARIM_EXPECTED, precision, recall, scoreScenario, seriesId, sumCounts } from "./detector-score";

/** 12 mid-month dates (every cycle length, incl. February) plus pay-day-cap and year-edge dates. */
const TODAYS = [
  ...Array.from({ length: 12 }, (_, m) => `2026-${String(m + 1).padStart(2, "0")}-14`),
  "2026-01-11",
  "2026-02-10",
  "2026-08-12",
  "2026-11-29",
  "2026-11-30",
  "2027-03-05",
];

type Scenario = { name: string; gen: (today: string) => SeedLedger; trim?: number; expected: readonly string[] };
const SCENARIOS: Scenario[] = [
  { name: "karim", gen: generateKarim, expected: KARIM_EXPECTED },
  { name: "control", gen: generateControl, expected: [] },
  { name: "karim-2cyc", gen: generateKarim, trim: 2, expected: [] },
];

async function snapshot(s: Scenario, today: string): Promise<LedgerSnapshot> {
  const db = await getDb(":memory:");
  try {
    await migrate(db);
    const snap = await buildSnapshot(db, await loadLedger(db, s.gen(today)), today);
    return s.trim === undefined ? snap : { ...snap, past: snap.past.slice(0, s.trim) };
  } finally {
    await db.close();
  }
}

async function main(): Promise<void> {
  const score = emptyScore();
  const misses: string[] = [];
  for (const s of SCENARIOS) {
    for (const today of TODAYS) {
      const got = runDetectors(await snapshot(s, today)).map((f) => seriesId(f.key));
      scoreScenario(score, s.expected, got);
      const extra = got.filter((id) => !s.expected.includes(id));
      const missed = s.expected.filter((id) => !got.includes(id));
      if (extra.length || missed.length) misses.push(`${s.name} @ ${today}: missed [${missed.join(", ")}] extra [${extra.join(", ")}]`);
    }
  }

  console.log(`scenarios: ${SCENARIOS.map((s) => s.name).join(", ")} x ${TODAYS.length} dates`);
  console.log("detector             | TP  | FP | FN | precision | recall");
  const row = (name: string, c: { tp: number; fp: number; fn: number }) =>
    console.log(
      `${name.padEnd(20)} | ${String(c.tp).padStart(3)} | ${String(c.fp).padStart(2)} | ${String(c.fn).padStart(2)} | ${fmt(precision(c)).padStart(9)} | ${fmt(recall(c)).padStart(6)}`,
    );
  for (const t of DETECTOR_TYPES) row(t, score[t]);
  row("ALL", sumCounts(score));
  if (misses.length) {
    console.log("\nmismatches:");
    for (const m of misses) console.log(`  ${m}`);
  } else console.log("\nmismatches: none");
}

await main();
