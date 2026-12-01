import type { Cycle } from "./types";

const MS_PER_DAY = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

type Ymd = { y: number; m: number; d: number };

function parse(date: string): Ymd {
  const match = DATE_RE.exec(date);
  if (!match) throw new Error(`Invalid date: ${date}`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > lastDayOfMonth(y, m)) throw new Error(`Invalid date: ${date}`);
  return { y, m, d };
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

function format(y: number, m: number, d: number): string {
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

/** m is 1-12. */
function lastDayOfMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function toDayNumber(date: string): number {
  const { y, m, d } = parse(date);
  return Date.UTC(y, m - 1, d) / MS_PER_DAY;
}

function fromDayNumber(n: number): string {
  const t = new Date(n * MS_PER_DAY);
  return format(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** `date` plus `n` calendar days (negative goes back), `YYYY-MM-DD`. */
export function addDays(date: string, n: number): string {
  return fromDayNumber(toDayNumber(date) + n);
}

function assertPayDay(payDay: number): void {
  if (!Number.isInteger(payDay) || payDay < 1 || payDay > 31) {
    throw new Error(`Invalid pay day: ${payDay}`);
  }
}

/** Cycle start in the given month: min(payDay, last day of that month). m is 1-12. */
function startIn(y: number, m: number, payDay: number): string {
  return format(y, m, Math.min(payDay, lastDayOfMonth(y, m)));
}

function nextMonth(y: number, m: number): [number, number] {
  return m === 12 ? [y + 1, 1] : [y, m + 1];
}

function prevMonth(y: number, m: number): [number, number] {
  return m === 1 ? [y - 1, 12] : [y, m - 1];
}

/** The pay-day cycle containing `date`. Pay days past a month's end clamp to its last day. */
export function cycleFor(date: string, payDay: number): Cycle {
  assertPayDay(payDay);
  const { y, m } = parse(date);
  let [sy, sm] = [y, m];
  let start = startIn(sy, sm, payDay);
  if (date < start) {
    [sy, sm] = prevMonth(y, m);
    start = startIn(sy, sm, payDay);
  }
  const [ny, nm] = nextMonth(sy, sm);
  const nextStart = startIn(ny, nm, payDay);
  const lengthDays = toDayNumber(nextStart) - toDayNumber(start);
  return { start, end: fromDayNumber(toDayNumber(nextStart) - 1), lengthDays };
}

/** Days left in the cycle including `today`, clamped to [0, lengthDays]. */
export function daysRemaining(today: string, c: Cycle): number {
  return clamp(toDayNumber(c.end) - toDayNumber(today) + 1, 0, c.lengthDays);
}

/** Days passed in the cycle including `today`, clamped to [0, lengthDays]. */
export function daysElapsed(today: string, c: Cycle): number {
  return clamp(toDayNumber(today) - toDayNumber(c.start) + 1, 0, c.lengthDays);
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** The `n` cycles before the current one, most recent first. */
export function completedCycles(today: string, payDay: number, n: number): Cycle[] {
  const out: Cycle[] = [];
  let cursor = cycleFor(today, payDay);
  for (let i = 0; i < n; i++) {
    cursor = cycleFor(fromDayNumber(toDayNumber(cursor.start) - 1), payDay);
    out.push(cursor);
  }
  return out;
}

/** The cycle `n` cycles after `c` (n >= 0; 0 returns `c`). */
export function advanceCycle(c: Cycle, payDay: number, n: number): Cycle {
  let cursor = c;
  for (let i = 0; i < n; i++) cursor = cycleFor(fromDayNumber(toDayNumber(cursor.end) + 1), payDay);
  return cursor;
}

/**
 * Whole calendar months from `from` to `to`, minimum 1. A month counts once
 * `to`'s day-of-month reaches `from`'s (clamped to the target month's length).
 */
export function monthsBetween(from: string, to: string): number {
  const a = parse(from);
  const b = parse(to);
  let months = (b.y - a.y) * 12 + (b.m - a.m);
  if (b.d < Math.min(a.d, lastDayOfMonth(b.y, b.m))) months -= 1;
  return Math.max(1, months);
}
