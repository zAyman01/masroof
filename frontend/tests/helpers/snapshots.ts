import { getDb, migrate } from "../../src/db/client";
import { generateControl, generateKarim, loadLedger } from "../../src/db/seed-data";
import type { LedgerSnapshot } from "../../src/domain/snapshot";
import { buildSnapshot } from "../../src/services/ledger";

/** Several `today` values, including February (28-day cycle). */
export const TODAYS = ["2026-11-29", "2026-08-14", "2026-02-14", "2027-03-05"] as const;

function snapshotOf(gen: typeof generateKarim, today: string): LedgerSnapshot {
  const db = getDb(":memory:");
  migrate(db);
  const userId = loadLedger(db, gen(today));
  return buildSnapshot(db, userId, today);
}

export const karimSnapshot = (today: string) => snapshotOf(generateKarim, today);
export const controlSnapshot = (today: string) => snapshotOf(generateControl, today);
