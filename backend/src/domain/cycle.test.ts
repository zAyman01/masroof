import { describe, expect, it } from "vitest";
import {
  addDays,
  advanceCycle,
  completedCycles,
  cycleFor,
  daysElapsed,
  daysRemaining,
  monthsBetween,
} from "./cycle";

function addDay(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

describe("cycleFor", () => {
  it("normal month", async () => {
    expect(cycleFor("2026-11-29", 25)).toEqual({ start: "2026-11-25", end: "2026-12-24", lengthDays: 30 });
  });
  it("date before pay day belongs to previous month's cycle", async () => {
    expect(cycleFor("2026-11-10", 25)).toEqual({ start: "2026-10-25", end: "2026-11-24", lengthDays: 31 });
  });
  it("pay day itself starts the cycle; day before ends the prior", async () => {
    expect(cycleFor("2026-11-25", 25).start).toBe("2026-11-25");
    expect(cycleFor("2026-11-24", 25).end).toBe("2026-11-24");
  });
  it("year boundaries", async () => {
    expect(cycleFor("2027-01-05", 25)).toEqual({ start: "2026-12-25", end: "2027-01-24", lengthDays: 31 });
    expect(cycleFor("2026-12-30", 25)).toEqual({ start: "2026-12-25", end: "2027-01-24", lengthDays: 31 });
  });
  it("pay day 31 clamps in short months", async () => {
    expect(cycleFor("2026-02-15", 31)).toEqual({ start: "2026-01-31", end: "2026-02-27", lengthDays: 28 });
    expect(cycleFor("2026-02-28", 31).start).toBe("2026-02-28");
    expect(cycleFor("2026-04-30", 31).start).toBe("2026-04-30");
    expect(cycleFor("2026-03-15", 31).start).toBe("2026-02-28");
  });
  it("pay day 29/30 clamp in February, leap year aware", async () => {
    expect(cycleFor("2026-02-28", 29).start).toBe("2026-02-28");
    expect(cycleFor("2028-02-28", 29).start).toBe("2028-01-29");
    expect(cycleFor("2028-02-29", 29).start).toBe("2028-02-29");
    expect(cycleFor("2026-02-28", 30).start).toBe("2026-02-28");
  });
  it("pay day 1", async () => {
    expect(cycleFor("2026-02-10", 1)).toEqual({ start: "2026-02-01", end: "2026-02-28", lengthDays: 28 });
  });
  it("cycles tile with no gap or overlap for pay day 29-31 across 2 years", async () => {
    for (const payDay of [29, 30, 31]) {
      let c = cycleFor("2026-01-01", payDay);
      for (let i = 0; i < 26; i++) {
        const next = cycleFor(addDay(c.end), payDay);
        expect(next.start).toBe(addDay(c.end));
        expect(next.start > c.start).toBe(true);
        c = next;
      }
    }
  });
  it("every date within a cycle maps back to that cycle", async () => {
    const c = cycleFor("2026-02-15", 31);
    expect(cycleFor(c.start, 31)).toEqual(c);
    expect(cycleFor(c.end, 31)).toEqual(c);
  });
  it("rejects invalid pay day or date", async () => {
    expect(() => cycleFor("2026-11-29", 0)).toThrow();
    expect(() => cycleFor("2026-11-29", 32)).toThrow();
    expect(() => cycleFor("2026-11-29", 1.5)).toThrow();
    expect(() => cycleFor("2026-13-01", 25)).toThrow();
    expect(() => cycleFor("2026-02-30", 25)).toThrow();
    expect(() => cycleFor("nope", 25)).toThrow();
  });
});

describe("daysRemaining / daysElapsed", () => {
  it("include today", async () => {
    const c = cycleFor("2026-12-24", 25);
    expect(daysRemaining("2026-12-24", c)).toBe(1);
    expect(daysElapsed("2026-12-24", c)).toBe(30);
    const c2 = cycleFor("2026-11-25", 25);
    expect(daysElapsed("2026-11-25", c2)).toBe(1);
    expect(daysRemaining("2026-11-25", c2)).toBe(30);
    expect(daysRemaining("2026-11-29", c2)).toBe(26);
    expect(daysElapsed("2026-11-29", c2)).toBe(5);
  });
  it("elapsed + remaining - 1 equals cycle length", async () => {
    const c = cycleFor("2026-11-29", 25);
    expect(daysElapsed("2026-11-29", c) + daysRemaining("2026-11-29", c) - 1).toBe(c.lengthDays);
  });
  it("clamps for dates outside the cycle", async () => {
    const c = cycleFor("2026-11-29", 25);
    expect(daysRemaining("2026-12-30", c)).toBe(0);
    expect(daysElapsed("2026-11-01", c)).toBe(0);
    expect(daysRemaining("2026-11-01", c)).toBe(c.lengthDays);
    expect(daysElapsed("2027-02-01", c)).toBe(c.lengthDays);
  });
});

describe("completedCycles", () => {
  it("returns most recent first, excluding current", async () => {
    expect(completedCycles("2026-11-29", 25, 2).map((c) => c.start)).toEqual(["2026-10-25", "2026-09-25"]);
  });
  it("is contiguous across short months", async () => {
    const cs = completedCycles("2026-05-10", 31, 4);
    expect(cs.map((c) => c.start)).toEqual(["2026-03-31", "2026-02-28", "2026-01-31", "2025-12-31"]);
    expect(cs[0].end).toBe("2026-04-29");
    for (let i = 0; i < cs.length - 1; i++) expect(addDay(cs[i + 1].end)).toBe(cs[i].start);
  });
  it("n = 0 gives empty", async () => {
    expect(completedCycles("2026-11-29", 25, 0)).toEqual([]);
  });
});

describe("monthsBetween", () => {
  it("whole months", async () => {
    expect(monthsBetween("2026-11-29", "2027-06-30")).toBe(7);
    expect(monthsBetween("2026-11-29", "2027-06-28")).toBe(6);
    expect(monthsBetween("2026-01-15", "2026-03-15")).toBe(2);
  });
  it("min 1", async () => {
    expect(monthsBetween("2026-11-29", "2026-12-01")).toBe(1);
    expect(monthsBetween("2026-11-29", "2026-11-29")).toBe(1);
    expect(monthsBetween("2026-11-29", "2026-01-01")).toBe(1);
  });
  it("end-of-month counts as full month", async () => {
    expect(monthsBetween("2026-01-31", "2026-02-28")).toBe(1);
  });
});

describe("advanceCycle", () => {
  it("n = 0 returns the same cycle", async () => {
    const c = cycleFor("2026-11-29", 25);
    expect(advanceCycle(c, 25, 0)).toEqual(c);
  });
  it("moves forward n cycles, never skipping or overlapping", async () => {
    const c = cycleFor("2026-11-29", 25);
    expect(advanceCycle(c, 25, 1)).toEqual(cycleFor("2026-12-25", 25));
    expect(advanceCycle(c, 25, 2).start).toBe("2027-01-25");
  });
  it("clamps pay day 31 in short months", async () => {
    const c = cycleFor("2026-01-31", 31);
    expect(advanceCycle(c, 31, 1).start).toBe("2026-02-28");
    expect(advanceCycle(c, 31, 2).start).toBe("2026-03-31");
  });
});

describe("addDays", () => {
  it("adds and subtracts across month, year and leap-day boundaries", async () => {
    expect(addDays("2026-11-18", 7)).toBe("2026-11-25");
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-03-01", 0)).toBe("2026-03-01");
  });
  it("rejects invalid dates", async () => {
    expect(() => addDays("2026-02-30", 1)).toThrow(/Invalid date/);
  });
});
