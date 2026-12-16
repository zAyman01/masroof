/**
 * The ledger's dynamic routes are prerendered for a bounded window of years, because a static
 * export cannot render a route for parameters it does not know at build time. Widening the window
 * is a one-line change and costs one small HTML file per month.
 */
export const STATIC_LEDGER_YEARS = [2023, 2024, 2025, 2026, 2027, 2028];

export const STATIC_LEDGER_MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

export function staticLedgerYearParams(): Array<{ year: string }> {
  return STATIC_LEDGER_YEARS.map((year) => ({ year: String(year) }));
}

export function staticLedgerMonthParams(): Array<{ year: string; month: string }> {
  return STATIC_LEDGER_YEARS.flatMap((year) =>
    // Zero-padded, the same shape the app links to (`groupByMonth` slices `MM` out of the date).
    STATIC_LEDGER_MONTHS.map((month) => ({ year: String(year), month: String(month).padStart(2, "0") })),
  );
}
