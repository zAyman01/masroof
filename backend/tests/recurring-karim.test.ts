import { beforeAll, describe, expect, it } from "vitest";
import { getDb, migrate } from "../src/db/client";
import { generateKarim, loadLedger } from "../src/db/seed-data";
import { detectRecurring } from "@masroof/domain/recurring";
import { buildSnapshot } from "../src/services/ledger";

const TODAY = "2026-11-29";

describe("detectRecurring on the Karim seed", () => {
  let byKey: Record<string, any>;
  beforeAll(async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    const userId = await loadLedger(db, generateKarim(TODAY));
    const found = detectRecurring(await buildSnapshot(db, userId, TODAY));
    byKey = Object.fromEntries(found.map((r) => [r.seriesKey, r]));
  });

  it("finds shahid with a 16.7% price rise", async () => {
    expect(byKey.shahid.priceChangePct).toBe(16.7);
    expect(byKey.shahid.amounts.slice(-2)).toEqual([15000, 17500]);
    expect(byKey.shahid.lastAmount).toBe(17500);
  });

  it("finds anghami at a flat 60 EGP", async () => {
    expect(byKey.anghami.priceChangePct).toBeNull();
    expect(new Set(byKey.anghami.amounts)).toEqual(new Set([6000]));
  });

  it("does not flag one-off shopping merchants", async () => {
    expect(byKey["ride hailing"]).toBeUndefined();
    expect(byKey["el shifa pharmacy"]).toBeUndefined();
  });
});
