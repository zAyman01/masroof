import type { SafeToSpend } from "@masroof/domain/formulas";
import type { DashboardDto, LedgerRow } from "./dashboard";
import { dict, type Lang } from "./i18n";
import { fill } from "./insights";

const DAY_MS = 86_400_000;
const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/**
 * The dashboard's page header: "<month of the cycle start> ledger", and "page d of L" where d is
 * the day in the cycle (clamped to the cycle) and L the cycle's real length in days.
 */
export function ledgerPageHeader(cycle: { start: string; end: string }, today: string, lang: Lang): { title: string; page: number; of: number } {
  const start = utc(cycle.start);
  const of = Math.round((utc(cycle.end) - start) / DAY_MS) + 1;
  const page = Math.min(of, Math.max(1, Math.round((utc(today) - start) / DAY_MS) + 1));
  const month = new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en", { month: "long", timeZone: "UTC" }).format(start);
  return { title: fill(dict(lang).ledgerOf, { month }), page, of };
}

/** How the safe-to-spend figure is drawn: circled in green, plain at zero, stamped when overspent. */
export function safeState(s: SafeToSpend): "ok" | "zero" | "over" {
  if (s.reason === "overspent") return "over";
  if (s.safePerDay <= 0) return "zero";
  return "ok";
}

/** False for a brand-new account: nothing logged this cycle and no completed cycles. */
export function hasHistory(data: DashboardDto): boolean {
  return data.ledgerRows.length > 0 || data.history.some((h) => !h.current);
}

/** Greeting for the hour (0..23) in Cairo. */
export function greetingKey(hour: number): "greetMorning" | "greetEvening" {
  return hour < 12 ? "greetMorning" : "greetEvening";
}

/** The ledger page's double-ruled total: expenses on the page (income rows are shown, not summed). */
export function pageTotal(rows: Pick<LedgerRow, "amount" | "type">[]): number {
  return rows.reduce((sum, r) => (r.type === "expense" ? sum + r.amount : sum), 0);
}
