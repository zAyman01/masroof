/**
 * Deterministic multi-year historical transactions for demo accounts (2022-2026 prior to the
 * 6-cycle detector window). Kept separate from `generateKarim` so existing detector tests stay exact.
 */
import { getCategories } from "./categories";
import type { Db } from "./client";
import { insertTxns } from "./repo";
import type { SeedTxn } from "./seed-data";

const EGP = 100;

function lcg(seed: number): (n: number) => number {
  let state = seed >>> 0;
  return (n) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function fmtDate(year: number, month: number, day: number): string {
  const clamped = Math.min(Math.max(1, day), daysInMonth(year, month));
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

const YEAR_PROFILE: Record<number, { salary: number; rent: number; scale: number }> = {
  2022: { salary: 12_000, rent: 5_000, scale: 0.68 },
  2023: { salary: 14_000, rent: 6_000, scale: 0.78 },
  2024: { salary: 16_000, rent: 7_000, scale: 0.88 },
  2025: { salary: 17_000, rent: 7_500, scale: 0.94 },
  2026: { salary: 18_000, rent: 8_000, scale: 1.0 },
};

const GROCERY_STORES = ["el nour hypermarket", "carrefour", "seoudi", "abu ali grocery"];
const RESTAURANTS = ["koshary el zaeem", "grill house", "pizza roma", "shawarma station"];
const CAFES = ["cafe nour", "cilantro", "kiosk el amal"];
const SHOPS = ["city clothing", "home style", "tech corner"];

/**
 * Generates realistic monthly salaries, fixed bills, variable spending, and occasional bonuses
 * from `startYear-01-01` strictly up to `< beforeDate`.
 */
export function generateHistoricalTxns({
  startYear,
  beforeDate,
  payDay,
}: {
  startYear: number;
  beforeDate: string;
  payDay: number;
}): SeedTxn[] {
  const endYear = Number(beforeDate.slice(0, 4));
  const rng = lcg(0x48495354 ^ startYear);
  const out: SeedTxn[] = [];

  const push = (
    date: string,
    egp: number,
    type: "expense" | "income",
    categoryKey: string,
    merchantNorm: string,
    note: string,
    source: "seed" | "salary" = "seed",
  ) => {
    if (date >= beforeDate) return;
    out.push({ date, amount: Math.round(egp) * EGP, type, categoryKey, merchantNorm, note, source });
  };

  for (let year = startYear; year <= endYear; year++) {
    const profile = YEAR_PROFILE[year] ?? { salary: 18_000, rent: 8_000, scale: 1 };
    const j = (base: number, pct = 15) =>
      Math.max(25, Math.round((base * profile.scale * (100 - pct + rng(pct * 2 + 1))) / 100));

    for (let month = 1; month <= 12; month++) {
      const monthStart = fmtDate(year, month, 1);
      if (monthStart >= beforeDate) break;

      const salaryDate = fmtDate(year, month, Math.min(payDay, 28));
      push(salaryDate, profile.salary, "income", "salary", "salary", "", "salary");

      // Quarterly bonus or freelance income in Mar, Jun, Sep, Dec
      if (month % 3 === 0) {
        push(fmtDate(year, month, 15), 2_000 + rng(2_500), "income", "other_income", "freelance", "project bonus");
      }

      // Fixed monthly bills
      push(fmtDate(year, month, 1), profile.rent, "expense", "rent", "landlord", "monthly rent");
      push(fmtDate(year, month, 3), j(350, 5), "expense", "internet_mobile", "home internet", "internet bill");
      push(fmtDate(year, month, 4), j(120, 10), "expense", "water", "water company", "water bill");
      push(fmtDate(year, month, 5), j(90, 10), "expense", "gas", "gas company", "gas bill");
      push(fmtDate(year, month, 19), j(month >= 6 && month <= 9 ? 650 : 440, 12), "expense", "electricity", "electricity company", "electricity bill");
      push(fmtDate(year, month, 9), 60, "expense", "subscriptions", "anghami", "music");
      push(fmtDate(year, month, 18), year >= 2025 ? 175 : 150, "expense", "subscriptions", "shahid", "streaming");

      // Groceries (3 runs/month)
      push(fmtDate(year, month, 2), j(1_250, 15), "expense", "groceries", GROCERY_STORES[month % 4], "weekly groceries");
      push(fmtDate(year, month, 12), j(900, 15), "expense", "groceries", GROCERY_STORES[(month + 1) % 4], "groceries");
      push(fmtDate(year, month, 23), j(750, 15), "expense", "groceries", GROCERY_STORES[(month + 2) % 4], "groceries");

      // Eating out & coffee
      push(fmtDate(year, month, 6), j(340, 20), "expense", "eating_out", RESTAURANTS[month % 4], "dinner");
      push(fmtDate(year, month, 16), j(290, 20), "expense", "eating_out", RESTAURANTS[(month + 2) % 4], "lunch");
      push(fmtDate(year, month, 25), j(310, 20), "expense", "eating_out", RESTAURANTS[(month + 1) % 4], "weekend meal");
      push(fmtDate(year, month, 8), j(180, 20), "expense", "coffee_snacks", CAFES[month % 3], "coffee");
      push(fmtDate(year, month, 20), j(160, 20), "expense", "coffee_snacks", CAFES[(month + 1) % 3], "coffee & snacks");

      // Transport & health
      push(fmtDate(year, month, 7), j(240, 15), "expense", "transport_fuel", "total fuel", "fuel");
      push(fmtDate(year, month, 21), j(210, 15), "expense", "transport_fuel", "uber", "rides");
      push(fmtDate(year, month, 14), j(220, 25), "expense", "health", "el shifa pharmacy", "pharmacy");

      // Occasional bigger seasonal expenses (Apr & Oct shopping; Aug travel/other)
      if (month === 4 || month === 10) {
        push(fmtDate(year, month, 11), j(3_800, 20), "expense", "shopping", SHOPS[month % 3], "seasonal shopping");
      } else {
        push(fmtDate(year, month, 11), j(650, 25), "expense", "shopping", SHOPS[(month + 1) % 3], "shopping");
      }
      if (month === 8) {
        push(fmtDate(year, month, 15), j(5_500, 15), "expense", "other", "summer trip", "family trip");
      }
    }
  }

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Idempotently writes historical transactions for `userId` using `salary:<YYYY-MM-DD>` and
 * `hist:<YYYY-MM>` batch keys. Safe to run repeatedly.
 */
export async function loadHistoricalTxns(db: Db, userId: number, txns: SeedTxn[]): Promise<number> {
  const ids = new Map((await getCategories(db)).map((c) => [c.key, c.id]));
  const categoryId = (key: string) => {
    const id = ids.get(key);
    if (id === undefined) throw new Error(`Unknown category key: ${key}`);
    return id;
  };

  const batches = new Map<string, SeedTxn[]>();
  for (const t of txns) {
    const batchId = t.source === "salary" ? `salary:${t.date}` : `hist:${t.date.slice(0, 7)}`;
    batches.set(batchId, [...(batches.get(batchId) ?? []), t]);
  }
  let inserted = 0;
  for (const [batchId, rows] of batches) {
    const res = await insertTxns(
      db,
      userId,
      batchId,
      rows.map(({ categoryKey, ...t }) => ({ ...t, categoryId: categoryId(categoryKey) })),
    );
    inserted += res.length;
  }
  return inserted;
}
