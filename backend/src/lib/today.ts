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
