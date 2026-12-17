/**
 * Deterministic demo ledgers (SPEC §12). Everything is relative to `today` and uses a seeded
 * LCG, so the same `today` always yields the same ledger. All names and amounts are fictional.
 *
 * - Karim: 6 completed cycles plus the current one (~day 12), planting one pattern per detector.
 * - Control: flat, healthy spending that must produce 0 findings.
 *
 * The generators are pure. `loadLedger` writes a ledger through the repo.
 */
import { completedCycles, cycleFor } from "@masroof/domain/cycle";
import type { Cycle, Piasters, Txn } from "@masroof/domain/types";
import { getCategories } from "./categories";
import type { Db } from "./client";
import { createUser, createUserForAuthAccount, userIdByAuthAccountId, insertTxns, upsertFixedItem, upsertGoal, type GoalInput, type NewUser, type TxnSource } from "./repo";

export type SeedTxn = Omit<Txn, "id" | "nature" | "essential" | "categoryId" | "source"> & {
  /** Category referenced by its stable key (see SEED_CATEGORIES). */
  categoryKey: string;
  source: Extract<TxnSource, "seed" | "salary">;
};
export type SeedFixedItem = { name: string; categoryKey: string; expectedAmount: Piasters };
export type SeedLedger = {
  user: NewUser;
  fixedItems: SeedFixedItem[];
  goals: Omit<GoalInput, "id">[];
  /** Sorted by date; salary rows first within a day. */
  txns: SeedTxn[];
};

const EGP = 100;
const SALARY = 18_000;
const COMPLETED = 6;
const MS_PER_DAY = 86_400_000;

// ------------------------------------------------------------------ helpers

/** Seeded 32-bit LCG (Numerical Recipes constants). */
function lcg(seed: number): (n: number) => number {
  let state = seed >>> 0;
  /** Integer in [0, n). */
  return (n) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
}
type Rng = ReturnType<typeof lcg>;

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Date of 1-based cycle day `day`. Every cycle has at least 28 days, so days 1-28 always fit. */
const onDay = (c: Cycle, day: number) => addDays(c.start, day - 1);

/** Pay day such that today is about day 12 of its cycle: day-of-month of (today − 11 days), capped at 28. */
export function seedPayDay(today: string): number {
  return Math.min(28, Number(addDays(today, -11).slice(8, 10)));
}

/** `n` whole-EGP amounts in [lo, hi] that add up to exactly `total`. */
function spread(rng: Rng, n: number, lo: number, hi: number, total: number): number[] {
  if (total < n * lo || total > n * hi) throw new Error("spread: total out of range");
  const xs = Array.from({ length: n }, () => lo + rng(hi - lo + 1));
  let diff = total - xs.reduce((a, b) => a + b, 0);
  for (let i = 0; diff !== 0; i = (i + 1) % n) {
    if (diff > 0 && xs[i] < hi) {
      xs[i] += 1;
      diff -= 1;
    } else if (diff < 0 && xs[i] > lo) {
      xs[i] -= 1;
      diff += 1;
    }
  }
  return xs;
}

/** `x` ± up to `pct` percent, whole EGP. */
const jitter = (rng: Rng, x: number, pct: number) => x + Math.round(((rng(2001) - 1000) / 1000) * (x * pct) / 100);

class Ledger {
  readonly txns: SeedTxn[] = [];
  expense(c: Cycle, day: number, egp: number, categoryKey: string, merchantNorm: string): void {
    this.txns.push({ date: onDay(c, day), amount: egp * EGP, type: "expense", categoryKey, merchantNorm, note: "", source: "seed" });
  }
  /** Same shape as repo.ensureSalary, so loading it under batch `salary:<start>` keeps that idempotent. */
  salary(c: Cycle): void {
    this.txns.push({ date: c.start, amount: SALARY * EGP, type: "income", categoryKey: "salary", merchantNorm: "salary", note: "", source: "salary" });
  }
  sorted(): SeedTxn[] {
    const rank = (t: SeedTxn) => (t.source === "salary" ? 0 : 1);
    return this.txns
      .map((t, i) => ({ t, i }))
      .sort((a, b) => a.t.date.localeCompare(b.t.date) || rank(a.t) - rank(b.t) || a.i - b.i)
      .map(({ t }) => t);
  }
}

/** Oldest completed cycle first, current cycle last. */
function cyclesFor(today: string, payDay: number): { done: Cycle[]; current: Cycle; todayDay: number } {
  const current = cycleFor(today, payDay);
  const todayDay = (Date.parse(today) - Date.parse(current.start)) / MS_PER_DAY + 1;
  return { done: completedCycles(today, payDay, COMPLETED).reverse(), current, todayDay };
}

const GOAL = { name: "Emergency fund", target: 20_000 * EGP, saved: 2_000 * EGP, deadline: null, monthlyContribution: 1_000 * EGP };

// Fixed bills, by cycle day. Electricity and shahid land after day 15, so the current cycle
// (today is day 12-15) has not been billed for them yet.
const DAY = { rent: 1, internet: 2, water: 3, gas: 4, anghami: 9, shahid: 18, electricity: 20 } as const;

function fixedBills(l: Ledger, c: Cycle, rent: number, upToDay: number, electricity: number): void {
  const bill = (day: number, egp: number, key: string, merchant: string) => {
    if (day <= upToDay) l.expense(c, day, egp, key, merchant);
  };
  bill(DAY.rent, rent, "rent", "landlord");
  bill(DAY.internet, 350, "internet_mobile", "home internet");
  bill(DAY.water, 120, "water", "water company");
  bill(DAY.gas, 90, "gas", "gas company");
  bill(DAY.electricity, electricity, "electricity", "electricity company");
}

// ------------------------------------------------------------------- Karim

const KARIM_ELECTRICITY = [430, 440, 450, 520, 600, 690];
const KARIM_SHAHID = [150, 150, 150, 150, 150, 175];
const KARIM_EATING_OUT = [800, 800, 800, 900, 1_100, 1_350];
const SHOPS = ["city clothing", "tech corner", "home style"];
const RESTAURANTS = ["grill house", "koshary el zaeem", "pizza roma", "shawarma station"];
const COFFEE_SHOPS = ["cafe nour", "kiosk el amal"];

/** 22 coffee/snack buy days spread over days 1-27. */
const coffeeDays = Array.from({ length: 22 }, (_, k) => 1 + Math.floor((k * 28) / 22));
const RIDE_DAYS = [2, 5, 9, 12, 16, 19, 23, 26];

/** Four meals on `days`, 30/30/20/20 of `total`, first two inside week 1. */
function meals(l: Ledger, c: Cycle, i: number, total: number, days: readonly number[]): void {
  const a = Math.round(total * 0.3);
  const cc = Math.round(total * 0.2);
  [a, a, cc, total - 2 * a - cc].forEach((amt, j) => l.expense(c, days[j], amt, "eating_out", RESTAURANTS[(i + j) % 4]));
}

function shopping(l: Ledger, c: Cycle, i: number, rng: Rng): void {
  l.expense(c, 2, jitter(rng, 500, 2), "shopping", SHOPS[i % 3]);
  l.expense(c, 6, jitter(rng, 450, 2), "shopping", SHOPS[(i + 1) % 3]);
}

function smallBuys(l: Ledger, c: Cycle, rng: Rng, upToDay: number, coffeeTotal: number, rideTotal: number): void {
  const cDays = coffeeDays.filter((d) => d <= upToDay);
  spread(rng, cDays.length, 25, 45, coffeeTotal).forEach((amt, k) =>
    l.expense(c, cDays[k], amt, "coffee_snacks", COFFEE_SHOPS[k % 2]),
  );
  const rDays = RIDE_DAYS.filter((d) => d <= upToDay);
  spread(rng, rDays.length, 30, 48, rideTotal).forEach((amt, k) => l.expense(c, rDays[k], amt, "transport_fuel", "ride hailing"));
}

export function generateKarim(today: string): SeedLedger {
  const payDay = seedPayDay(today);
  const { done, current } = cyclesFor(today, payDay);
  const rng = lcg(0x6b617269); // "kari"
  const l = new Ledger();

  done.forEach((c, i) => {
    l.salary(c);
    fixedBills(l, c, 8_000, 28, KARIM_ELECTRICITY[i]);
    l.expense(c, DAY.anghami, 60, "subscriptions", "anghami");
    l.expense(c, DAY.shahid, KARIM_SHAHID[i], "subscriptions", "shahid");

    // ~2,900 groceries, ~70% in a big payday shop on days 1 and 4
    l.expense(c, 1, jitter(rng, 1_250, 2), "groceries", "el nour hypermarket");
    l.expense(c, 4, jitter(rng, 800, 2), "groceries", "el nour hypermarket");
    for (const [day, egp] of [[11, 300], [17, 280], [24, 270]]) l.expense(c, day, jitter(rng, egp, 2), "groceries", "abu ali grocery");
    shopping(l, c, i, rng);
    meals(l, c, i, KARIM_EATING_OUT[i], [2, 5, 13, 22]);
    smallBuys(l, c, rng, 28, 770, 312);
    l.expense(c, 8, jitter(rng, 90, 2), "health", "el shifa pharmacy");
    l.expense(c, 21, jitter(rng, 90, 2), "health", "el shifa pharmacy");
  });

  // Current cycle: bills paid so far, and exactly 6,000 EGP of variable spend by day 12.
  const c = current;
  l.salary(c);
  fixedBills(l, c, 8_000, 12, 0);
  l.expense(c, DAY.anghami, 60, "subscriptions", "anghami");
  const before = l.txns.length;
  shopping(l, c, COMPLETED, rng);
  meals(l, c, COMPLETED, 1_250, [2, 5, 9, 11]);
  smallBuys(l, c, rng, 12, 350, 156);
  l.expense(c, 8, 90, "health", "el shifa pharmacy");
  const spent = l.txns.slice(before).reduce((a, t) => a + t.amount, 0) / EGP;
  const groceries = 6_000 - spent;
  const g1 = Math.round(groceries * 0.5);
  const g4 = Math.round(groceries * 0.3);
  l.expense(c, 1, g1, "groceries", "el nour hypermarket");
  l.expense(c, 4, g4, "groceries", "el nour hypermarket");
  l.expense(c, 10, groceries - g1 - g4, "groceries", "abu ali grocery");

  return {
    user: { name: "Karim", language: "ar", salary: SALARY * EGP, payDay },
    fixedItems: [
      { name: "Rent", categoryKey: "rent", expectedAmount: 8_000 * EGP },
      { name: "Electricity", categoryKey: "electricity", expectedAmount: 690 * EGP },
      { name: "Water", categoryKey: "water", expectedAmount: 120 * EGP },
      { name: "Gas", categoryKey: "gas", expectedAmount: 90 * EGP },
      { name: "Internet", categoryKey: "internet_mobile", expectedAmount: 350 * EGP },
      { name: "Shahid", categoryKey: "subscriptions", expectedAmount: 175 * EGP },
      { name: "Anghami", categoryKey: "subscriptions", expectedAmount: 60 * EGP },
    ],
    goals: [{ ...GOAL }],
    txns: l.sorted(),
  };
}

// ----------------------------------------------------------------- control

/** ~200 EGP every day: a grocery run plus a meal (odd days) or a ride (even days), all over 50 EGP. */
function dailySpend(l: Ledger, c: Cycle, day: number, rng: Rng): void {
  l.expense(c, day, jitter(rng, 110, 4), "groceries", "el baraka market");
  if (day % 2) l.expense(c, day, jitter(rng, 90, 4), "eating_out", "family kitchen");
  else l.expense(c, day, jitter(rng, 90, 4), "transport_fuel", "ride hailing");
}

export function generateControl(today: string): SeedLedger {
  const payDay = seedPayDay(today);
  const { done, current, todayDay } = cyclesFor(today, payDay);
  const rng = lcg(0x636f6e74); // "cont"
  const l = new Ledger();

  for (const c of done) {
    l.salary(c);
    fixedBills(l, c, 7_000, 28, 430);
    for (let day = 1; day <= c.lengthDays; day++) dailySpend(l, c, day, rng);
  }
  l.salary(current);
  fixedBills(l, current, 7_000, todayDay, 430);
  for (let day = 1; day <= todayDay; day++) dailySpend(l, current, day, rng);

  return {
    user: { name: "Control", language: "ar", salary: SALARY * EGP, payDay },
    fixedItems: [
      { name: "Rent", categoryKey: "rent", expectedAmount: 7_000 * EGP },
      { name: "Electricity", categoryKey: "electricity", expectedAmount: 430 * EGP },
      { name: "Water", categoryKey: "water", expectedAmount: 120 * EGP },
      { name: "Gas", categoryKey: "gas", expectedAmount: 90 * EGP },
      { name: "Internet", categoryKey: "internet_mobile", expectedAmount: 350 * EGP },
    ],
    goals: [{ ...GOAL }],
    txns: l.sorted(),
  };
}

// -------------------------------------------------------------------- load

/**
 * Inserts a ledger as a new user through the repo and returns the user id. Salary rows go in
 * under batch `salary:<date>` (what ensureSalary uses); every other day is one `seed:<date>` batch.
 * Call migrate(db) first.
 */
/**
 * Loads the ledger for a new user, or for a new user linked to `authAccountId`.
 * Refuses a login that already has a profile: merging would mix pay days and duplicate items.
 */
export async function loadLedger(db: Db, ledger: SeedLedger, authAccountId?: string): Promise<number> {
  const ids = new Map((await getCategories(db)).map((c) => [c.key, c.id]));
  const categoryId = (key: string) => {
    const id = ids.get(key);
    if (id === undefined) throw new Error(`Unknown category key: ${key}`);
    return id;
  };

  if (authAccountId && (await userIdByAuthAccountId(db, authAccountId)) !== null) {
    throw new Error("This login already has a profile; seed onto a login that has not done setup yet");
  }
  const userId = authAccountId
    ? await createUserForAuthAccount(db, authAccountId, ledger.user)
    : await createUser(db, ledger.user);
  for (const f of ledger.fixedItems) {
    await upsertFixedItem(db, userId, { name: f.name, categoryId: categoryId(f.categoryKey), expectedAmount: f.expectedAmount });
  }
  for (const g of ledger.goals) await upsertGoal(db, userId, g);

  const batches = new Map<string, SeedTxn[]>();
  for (const t of ledger.txns) {
    const batchId = t.source === "salary" ? `salary:${t.date}` : `seed:${t.date}`;
    batches.set(batchId, [...(batches.get(batchId) ?? []), t]);
  }
  for (const [batchId, rows] of batches) {
    await insertTxns(
      db,
      userId,
      batchId,
      rows.map(({ categoryKey, ...t }) => ({ ...t, categoryId: categoryId(categoryKey) })),
    );
  }
  return userId;
}
