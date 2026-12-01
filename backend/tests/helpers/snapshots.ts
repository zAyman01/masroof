import { getDb, migrate } from "../../src/db/client";
import { generateControl, generateKarim, loadLedger } from "../../src/db/seed-data";
import type { LedgerSnapshot } from "../../src/domain/snapshot";
import { buildSnapshot } from "../../src/services/ledger";

/** Several `today` values, including February (28-day cycle). */
export const TODAYS = ["2026-11-29", "2026-08-14", "2026-02-14", "2027-03-05"] as const;

async function snapshotOf(gen: typeof generateKarim, today: string): Promise<LedgerSnapshot> {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await loadLedger(db, gen(today));
  return await buildSnapshot(db, userId, today);
}

export const karimSnapshot = (today: string) => snapshotOf(generateKarim, today);
export const controlSnapshot = (today: string) => snapshotOf(generateControl, today);
