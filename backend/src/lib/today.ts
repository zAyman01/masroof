const CAIRO_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The calendar date in Africa/Cairo at `now`, as `YYYY-MM-DD`. */
export function todayCairo(now: Date = new Date()): string {
  return CAIRO_DATE.format(now);
}

/** `YYYY-MM-DD` that is a real calendar date (rejects 2026-02-30). */
export function isRealDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString().slice(0, 10) === s;
}

/** The `?today=` override if it is a real date, else today in Cairo. `null` when the override is malformed. */
export function resolveToday(override: string | undefined): string | null {
  if (override === undefined) return todayCairo();
  return isRealDate(override) ? override : null;
}
