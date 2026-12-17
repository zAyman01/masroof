import { beforeEach, describe, expect, it } from "vitest";
import { MemoryDb } from "./memory";
import { resetSweep, shouldSweep, sweepExpired } from "./sweep";

const NOW = 1_800_000_000_000;
const NOW_SEC = Math.floor(NOW / 1000);

let db: MemoryDb;

beforeEach(async () => {
  resetSweep();
  db = new MemoryDb();
});

describe("sweepExpired", () => {
  it("removes the counters whose window has passed", async () => {
    await db.bumpCounter("rl:old", NOW_SEC - 10);
    await db.bumpCounter("rl:fresh", NOW_SEC + 600);

    const removed = await sweepExpired(db, NOW);

    expect(removed).toBe(1);
    expect(await db.getCounter("rl:old")).toBe(0);
    expect(await db.getCounter("rl:fresh")).toBe(1);
  });

  it("runs at most once per interval", async () => {
    await db.bumpCounter("rl:old", NOW_SEC - 10);
    expect(await sweepExpired(db, NOW)).toBe(1);
    // The second sweep in the same window does nothing and reports that it did not run.
    expect(await sweepExpired(db, NOW + 1_000)).toBe(-1);
  });

  it("runs again once the interval has passed", async () => {
    await db.bumpCounter("rl:old", NOW_SEC - 10);
    expect(await sweepExpired(db, NOW)).toBe(1);
    expect(await sweepExpired(db, NOW + 6 * 60 * 1000)).toBe(0);
  });

  it("keeps the sweep alive when the database refuses", async () => {
    const broken = {
      deleteExpiredCounters: async () => {
        throw new Error("database is down");
      },
    } as unknown as MemoryDb;
    // It must not throw: housekeeping never takes the product down.
    await expect(sweepExpired(broken, NOW)).resolves.toBe(0);
  });
});

describe("shouldSweep", () => {
  it("is true when the interval has passed since the last sweep", async () => {
    expect(shouldSweep(NOW)).toBe(true);
    // A sweep claims the interval; the predicate is only a check.
    await sweepExpired(db, NOW);
    expect(shouldSweep(NOW + 1_000)).toBe(false);
    expect(shouldSweep(NOW + 6 * 60 * 1000)).toBe(true);
  });
});
