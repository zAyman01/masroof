import { describe, expect, it } from "vitest";
import { completedCycles, cycleFor, daysElapsed } from "@masroof/domain/cycle";
import type { Cycle } from "@masroof/domain/types";
import { SEED_CATEGORIES } from "./categories";
import { getDb, migrate } from "./client";
import { ensureSalary, listFixedItems, listGoals, listTxns, userIdByAuthAccountId } from "./repo";
import { generateControl, generateKarim, loadLedger, type SeedLedger, type SeedTxn } from "./seed-data";

const EGP = 100;
const NATURE = new Map(SEED_CATEGORIES.map((c) => [c.key, c.nature]));

const isExpense = (t: SeedTxn) => t.type === "expense";
const isVariable = (t: SeedTxn) => isExpense(t) && NATURE.get(t.categoryKey) === "variable";
const isFixed = (t: SeedTxn) => isExpense(t) && NATURE.get(t.categoryKey) === "fixed";
const inCycle = (c: Cycle) => (t: SeedTxn) => t.date >= c.start && t.date <= c.end;
const sum = (ts: SeedTxn[]) => ts.reduce((a, t) => a + t.amount, 0);

function dayNum(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}
/** 1-based day of the cycle. */
const cycleDay = (date: string, c: Cycle) => dayNum(date) - dayNum(c.start) + 1;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Completed cycles oldest -> newest, plus the current cycle. */
function cyclesOf(l: SeedLedger, today: string) {
  return {
    done: completedCycles(today, l.user.payDay, 6).reverse(),
    current: cycleFor(today, l.user.payDay),
  };
}

/** SPEC §8 burn rate: run-out day vs cycle length for the current cycle. */
function runOutDay(l: SeedLedger, today: string): { runOut: number; length: number } {
  const c = cycleFor(today, l.user.payDay);
  const txns = l.txns.filter(inCycle(c));
  const income = sum(txns.filter((t) => t.type === "income"));
  const fixedKeys = new Set(SEED_CATEGORIES.filter((k) => k.kind === "expense" && k.nature === "fixed").map((k) => k.key));
  let fixed = 0;
  for (const key of fixedKeys) {
    const expected = l.fixedItems.filter((f) => f.categoryKey === key).reduce((a, f) => a + f.expectedAmount, 0);
    const actual = sum(txns.filter((t) => isExpense(t) && t.categoryKey === key));
    fixed += Math.max(expected, actual);
  }
  const goal = l.goals.reduce((a, g) => a + g.monthlyContribution, 0);
  const variable = sum(txns.filter(isVariable));
  const available = income - fixed - goal - variable;
  const elapsed = daysElapsed(today, c);
  return { runOut: elapsed + available / (variable / elapsed), length: c.lengthDays };
}

/** True when a merchant looks like a monthly charge: >= 3 txns, every gap 28-32 days. */
function looksMonthly(ts: SeedTxn[]): boolean {
  if (ts.length < 3) return false;
  const days = ts.map((t) => dayNum(t.date)).sort((a, b) => a - b);
  return days.slice(1).every((d, i) => d - days[i] >= 28 && d - days[i] <= 32);
}

function byMerchant(ts: SeedTxn[]): Map<string, SeedTxn[]> {
  const m = new Map<string, SeedTxn[]>();
  for (const t of ts) m.set(t.merchantNorm, [...(m.get(t.merchantNorm) ?? []), t]);
  return m;
}

// Today values chosen to hit: a 30/31-day current cycle, February (28-day cycle),
// and the pay-day cap (today - 11 days lands on the 29th-31st).
const TODAYS = ["2026-11-29", "2026-03-12", "2026-02-10", "2026-01-11", "2026-08-12"];

describe("generateKarim", () => {
  it("has 6 distinct completed cycles of salary plus the current one", async () => {
    const today = "2026-11-29";
    const k = generateKarim(today);
    expect(k.user.payDay).toBe(18);
    const salaries = k.txns.filter((t) => t.categoryKey === "salary");
    const { done, current } = cyclesOf(k, today);
    expect(salaries.map((t) => t.date).sort()).toEqual([...done.map((c) => c.start), current.start]);
    expect(new Set(salaries.map((t) => t.date)).size).toBe(7);
    for (const s of salaries) {
      expect(s).toMatchObject({ amount: 18_000 * EGP, type: "income", source: "salary", merchantNorm: "salary" });
    }
  });

  it("is deterministic", async () => {
    expect(generateKarim("2026-11-29")).toEqual(generateKarim("2026-11-29"));
    expect(generateControl("2026-11-29")).toEqual(generateControl("2026-11-29"));
  });

  it.each(TODAYS)("plants every detector pattern with margin (today %s)", (today) => {
    const k = generateKarim(today);
    const { done, current } = cyclesOf(k, today);
    expect(k.user.payDay).toBeLessThanOrEqual(28);
    expect(cycleDay(today, current)).toBeGreaterThanOrEqual(12);
    expect(cycleDay(today, current)).toBeLessThanOrEqual(15);

    // every amount is a positive integer, nothing after today, nothing before the oldest cycle
    for (const t of k.txns) {
      expect(Number.isInteger(t.amount)).toBe(true);
      expect(t.amount).toBeGreaterThan(0);
      expect(t.date <= today).toBe(true);
      expect(t.date >= done[0].start).toBe(true);
    }

    const perCycle = (pred: (t: SeedTxn) => boolean) => done.map((c) => sum(k.txns.filter(inCycle(c)).filter(pred)));
    const ofCat = (key: string) => (t: SeedTxn) => isExpense(t) && t.categoryKey === key;
    const ofMerchant = (m: string) => (t: SeedTxn) => isExpense(t) && t.merchantNorm === m;

    // FixedDrift: electricity strictly rising over the last 4, >= 10% over the last 3
    const elec = perCycle(ofCat("electricity"));
    expect(elec).toEqual([430, 440, 450, 520, 600, 690].map((x) => x * EGP));
    for (let i = 3; i < 6; i++) expect(elec[i]).toBeGreaterThan(elec[i - 1]);
    expect(elec[5]).toBeGreaterThanOrEqual(elec[2] * 1.1);

    // PriceIncrease: shahid 150 x5 then 175; monthly gaps; not yet charged in the current cycle
    expect(perCycle(ofMerchant("shahid"))).toEqual([150, 150, 150, 150, 150, 175].map((x) => x * EGP));
    const shahid = k.txns.filter(ofMerchant("shahid"));
    expect(shahid).toHaveLength(6);
    expect(looksMonthly(shahid)).toBe(true);
    expect(shahid.every((t) => t.categoryKey === "subscriptions")).toBe(true);

    // Recurring unreviewed: anghami 60 every cycle including the current one
    const anghami = k.txns.filter(ofMerchant("anghami"));
    expect(anghami.map((t) => t.amount)).toEqual(Array(7).fill(60 * EGP));
    expect(looksMonthly(anghami)).toBe(true);

    // CommitmentRatio: fixed expenses > 50% of salary in every completed cycle
    for (const f of perCycle(isFixed)) expect(f).toBeGreaterThan(9_000 * EGP);

    // PaydayFrontLoading: >= 45% of ALL variable spend in days 1-7; groceries + eating out >= 60%
    for (const c of done) {
      const v = k.txns.filter(inCycle(c)).filter(isVariable);
      const early = v.filter((t) => cycleDay(t.date, c) <= 7);
      expect(sum(early) / sum(v)).toBeGreaterThanOrEqual(0.45);
      const ge = (t: SeedTxn) => t.categoryKey === "groceries" || t.categoryKey === "eating_out";
      expect(sum(early.filter(ge)) / sum(v.filter(ge))).toBeGreaterThanOrEqual(0.6);
    }

    // SmallPurchaseCluster: 22 coffee/snack buys of 25-45 EGP, >= 10% of variable spend
    for (const c of done) {
      const v = k.txns.filter(inCycle(c)).filter(isVariable);
      const coffee = v.filter((t) => t.categoryKey === "coffee_snacks");
      expect(coffee).toHaveLength(22);
      for (const t of coffee) {
        expect(t.amount).toBeGreaterThanOrEqual(25 * EGP);
        expect(t.amount).toBeLessThanOrEqual(45 * EGP);
      }
      expect(sum(coffee) / sum(v)).toBeGreaterThanOrEqual(0.1);
    }

    // CategoryTrend: eating out 800,800,800,900,1100,1350; every other variable category flat
    expect(perCycle(ofCat("eating_out"))).toEqual([800, 800, 800, 900, 1100, 1350].map((x) => x * EGP));
    for (const key of ["groceries", "coffee_snacks", "transport_fuel", "shopping", "health"]) {
      const s = perCycle(ofCat(key));
      expect(s[5], key).toBeLessThan(median(s.slice(2, 5)) * 1.1);
      // the current partial cycle must not trip a trend either
      const cur = sum(k.txns.filter(inCycle(current)).filter(ofCat(key)));
      expect(cur, `${key} current`).toBeLessThan(median(s.slice(3, 6)) * 1.2);
    }
    expect(sum(k.txns.filter(inCycle(current)).filter(ofCat("eating_out")))).toBeLessThan(
      median(perCycle(ofCat("eating_out")).slice(3, 6)) * 1.2,
    );

    // only fixed bills and subscriptions look monthly; no variable merchant does
    for (const [m, ts] of byMerchant(k.txns.filter(isVariable))) expect(looksMonthly(ts), m).toBe(false);

    // BurnRate: current cycle variable spend is 6,000 by today and runs out before cycle end
    expect(sum(k.txns.filter(inCycle(current)).filter(isVariable))).toBe(6_000 * EGP);
    const burn = runOutDay(k, today);
    expect(burn.runOut).toBeLessThan(burn.length - 5);

    expect(k.goals).toEqual([
      { name: "Emergency fund", target: 20_000 * EGP, saved: 2_000 * EGP, deadline: null, monthlyContribution: 1_000 * EGP },
    ]);
  });
});

describe("generateControl", () => {
  it.each(TODAYS)("is flat and healthy (today %s)", (today) => {
    const c = generateControl(today);
    const { done, current } = cyclesOf(c, today);
    const perCycle = (pred: (t: SeedTxn) => boolean) => done.map((cy) => sum(c.txns.filter(inCycle(cy)).filter(pred)));
    const ofCat = (key: string) => (t: SeedTxn) => isExpense(t) && t.categoryKey === key;

    expect(c.user).toMatchObject({ salary: 18_000 * EGP, payDay: generateKarim(today).user.payDay });
    for (const t of c.txns) {
      expect(Number.isInteger(t.amount)).toBe(true);
      expect(t.date <= today).toBe(true);
    }
    expect(c.txns.filter((t) => t.categoryKey === "salary")).toHaveLength(7);

    // no subscriptions; rent 7,000; flat electricity 430
    expect(c.txns.some((t) => t.categoryKey === "subscriptions")).toBe(false);
    expect(perCycle(ofCat("rent"))).toEqual(Array(6).fill(7_000 * EGP));
    expect(perCycle(ofCat("electricity"))).toEqual(Array(6).fill(430 * EGP));

    // fixed clearly under 50% of salary
    for (const f of perCycle(isFixed)) expect(f).toBeLessThan(0.45 * 18_000 * EGP);

    // no purchase at or under 50 EGP
    for (const t of c.txns.filter(isExpense)) expect(t.amount).toBeGreaterThan(50 * EGP);

    // even spend: week-1 share near 7 / cycle length, far under 35%
    for (const cy of done) {
      const v = c.txns.filter(inCycle(cy)).filter(isVariable);
      const early = sum(v.filter((t) => cycleDay(t.date, cy) <= 7)) / sum(v);
      expect(early).toBeLessThan(0.3);
      expect(sum(v) / cy.lengthDays).toBeGreaterThan(180 * EGP);
      expect(sum(v) / cy.lengthDays).toBeLessThan(220 * EGP);
    }

    // no category trend: no cycle >= 10% above its trailing 3-cycle median
    for (const key of ["groceries", "eating_out", "transport_fuel", "coffee_snacks", "shopping", "health"]) {
      const s = perCycle(ofCat(key));
      for (let i = 3; i < 6; i++) expect(s[i], key).toBeLessThanOrEqual(median(s.slice(i - 3, i)) * 1.12);
    }

    // no monthly-looking variable merchant
    for (const [m, ts] of byMerchant(c.txns.filter(isVariable))) expect(looksMonthly(ts), m).toBe(false);

    // pace stays inside income
    const burn = runOutDay(c, today);
    expect(burn.runOut).toBeGreaterThan(burn.length + 5);
    expect(cycleDay(today, current)).toBeGreaterThanOrEqual(12);
  });
});

describe("loadLedger", () => {
  it("loads a ledger through the repo, with salary rows ensureSalary will not duplicate", async () => {
    const today = "2026-11-29";
    const db = await getDb(":memory:");
    await migrate(db);
    const k = generateKarim(today);
    const userId = await loadLedger(db, k);
    const all = await listTxns(db, userId, "2000-01-01", "2999-12-31");
    expect(all).toHaveLength(k.txns.length);
    expect(await listFixedItems(db, userId)).toHaveLength(k.fixedItems.length);
    expect(await listGoals(db, userId)).toHaveLength(1);

    await ensureSalary(db, userId, cycleFor(today, k.user.payDay));
    for (const c of completedCycles(today, k.user.payDay, 6)) await ensureSalary(db, userId, c);
    expect(await listTxns(db, userId, "2000-01-01", "2999-12-31")).toHaveLength(k.txns.length);

    const controlId = await loadLedger(db, generateControl(today));
    expect(controlId).not.toBe(userId);
    expect(await listTxns(db, userId, "2000-01-01", "2999-12-31")).toHaveLength(k.txns.length);
  });
});

describe("loadLedger with an AuthAccount", () => {
  it("attaches the demo user to that login", async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    const authAccountId = "11111111-1111-1111-1111-111111111111";
    const userId = await loadLedger(db, generateKarim("2026-11-29"), authAccountId);
    expect(await userIdByAuthAccountId(db, authAccountId)).toBe(userId);
  });

  it("refuses a login that already has a profile (no merge, no duplicates)", async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    const authAccountId = "11111111-1111-1111-1111-111111111111";
    await loadLedger(db, generateKarim("2026-11-29"), authAccountId);
    await expect(loadLedger(db, generateKarim("2026-11-29"), authAccountId)).rejects.toThrow(/already has a profile/);
  });
});
