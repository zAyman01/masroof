import { describe, expect, it } from "vitest";
import { getDb, migrate } from "../src/db/client";
import { generateKarim, loadLedger } from "../src/db/seed-data";
import { detectRecurring } from "../src/domain/recurring";
import { buildSnapshot } from "../src/services/ledger";

const TODAY = "2026-11-29";

describe("detectRecurring on the Karim seed", () => {
  const db = getDb(":memory:");
  migrate(db);
  const userId = loadLedger(db, generateKarim(TODAY));
  const found = detectRecurring(buildSnapshot(db, userId, TODAY));
  const byKey = Object.fromEntries(found.map((r) => [r.seriesKey, r]));

  it("finds shahid with a 16.7% price rise", () => {
    expect(byKey.shahid.priceChangePct).toBe(16.7);
    expect(byKey.shahid.amounts.slice(-2)).toEqual([15000, 17500]);
    expect(byKey.shahid.lastAmount).toBe(17500);
  });

  it("finds anghami at a flat 60 EGP", () => {
    expect(byKey.anghami.priceChangePct).toBeNull();
    expect(new Set(byKey.anghami.amounts)).toEqual(new Set([6000]));
  });

  it("does not flag one-off shopping merchants", () => {
    expect(byKey["ride hailing"]).toBeUndefined();
    expect(byKey["el shifa pharmacy"]).toBeUndefined();
  });
});
