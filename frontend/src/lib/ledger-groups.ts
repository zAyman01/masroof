import type { LedgerRow } from "./dashboard";
import type { Lang } from "./i18n";

export type PeriodSummary = {
  key: string;
  count: number;
  spent: number;
  income: number;
};

const YEAR_RE = /^\d{4}$/;
const MONTH_RE = /^(0?[1-9]|1[0-2])$/;
const HASH_RE = /^#txn-(\d+)$/;

/** Validates a 4-digit calendar year route param, else null. */
export function parseYearParam(raw: string): string | null {
  return YEAR_RE.test(raw) ? raw : null;
}

/** Validates a calendar month route param (1-12 or 01-12) and normalizes it to 2 digits, else null. */
export function parseMonthParam(raw: string): string | null {
  if (!MONTH_RE.test(raw)) return null;
  return raw.padStart(2, "0");
}

function summarizePeriods(rows: LedgerRow[], keyOf: (date: string) => string): PeriodSummary[] {
  const map = new Map<string, PeriodSummary>();
  for (const r of rows) {
    const key = keyOf(r.date);
    let entry = map.get(key);
    if (!entry) {
      entry = { key, count: 0, spent: 0, income: 0 };
      map.set(key, entry);
    }
    entry.count += 1;
    if (r.type === "income") entry.income += r.amount;
    else entry.spent += r.amount;
  }
  return [...map.values()].sort((a, b) => b.key.localeCompare(a.key));
}

/** Aggregates count, total spent, total income, and net balance for a list of rows. */
export function summarizeRows(rows: LedgerRow[]): { count: number; spent: number; income: number; net: number } {
  let spent = 0;
  let income = 0;
  for (const r of rows) {
    if (r.type === "income") income += r.amount;
    else spent += r.amount;
  }
  return { count: rows.length, spent, income, net: income - spent };
}

/** Percentage of income spent (0-100), or 100 when there is spending with zero income. */
export function spendRatio(spent: number, income: number): number {
  if (income > 0) return Math.min(100, Math.round((spent / income) * 100));
  return spent > 0 ? 100 : 0;
}

/** Non-empty calendar years (`YYYY`), sorted newest first, with count, total spent, and total income. */
export function groupByYear(rows: LedgerRow[]): PeriodSummary[] {
  return summarizePeriods(rows, (date) => date.slice(0, 4));
}

/** Non-empty calendar months (`MM`), sorted newest first, with count, total spent, and total income. */
export function groupByMonth(rows: LedgerRow[]): PeriodSummary[] {
  return summarizePeriods(rows, (date) => date.slice(5, 7));
}

/** Localized month name (e.g. "December" or "ديسمبر"). */
export function monthName(year: string, month: string, lang: Lang): string {
  const d = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en", { month: "long", timeZone: "UTC" }).format(d);
}

/** Extracts the transaction id from a `#txn-<id>` hash, else null. */
export function parseTxnHash(hash: string): number | null {
  const m = HASH_RE.exec(hash);
  if (!m) return null;
  const id = Number(m[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Finds `{ year, month }` for a transaction id in `rows`, else null. */
export function findRowPeriod(rows: LedgerRow[], id: number): { year: string; month: string } | null {
  const row = rows.find((r) => r.id === id);
  if (!row) return null;
  return { year: row.date.slice(0, 4), month: row.date.slice(5, 7) };
}
