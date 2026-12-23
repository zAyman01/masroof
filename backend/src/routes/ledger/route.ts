import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { getCategories } from "../../db/categories";
import { ensureSalary, getUser, ledgerTotals, listTxnsPage } from "../../db/repo";
import { cycleFor } from "@masroof/domain/cycle";
import { resolveToday } from "../../lib/today";
import { ledgerRows } from "../../services/ledger";
import { installmentAttributions } from "../../services/installments";
import { debtAttributions } from "../../services/debts";
import type { TxnCursor } from "../../db/types";

export const ledgerRoute = new Hono<AppEnv>();

const YEAR_RE = /^\d{4}$/;
const MONTH_RE = /^(0[1-9]|1[0-2])$/;

/** Rows per page. The default covers a busy year; the ceiling bounds one request. */
const DEFAULT_PAGE_SIZE = 200;
const MAX_PAGE_SIZE = 500;

/** The window the rows and the totals cover. */
type LedgerWindow = { from: string; to: string };

/**
 * Reads the year and month filters. Returns an error message, or the window they describe.
 *
 * Without a year the window is the whole ledger, which is why the totals are computed in the
 * database rather than from the rows on screen.
 */
function readWindow(
  year: string | undefined,
  month: string | undefined,
): { ok: true; window: LedgerWindow } | { ok: false; error: string } {
  if (year !== undefined && !YEAR_RE.test(year)) return { ok: false, error: "year must be YYYY" };
  if (month !== undefined) {
    if (year === undefined) return { ok: false, error: "month requires year" };
    if (!MONTH_RE.test(month)) return { ok: false, error: "month must be 01-12" };
  }
  return {
    ok: true,
    window: {
      from: year ? (month ? `${year}-${month}-01` : `${year}-01-01`) : "0000-01-01",
      to: year ? (month ? `${year}-${month}-31` : `${year}-12-31`) : "9999-12-31",
    },
  };
}

function parsePageSize(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_PAGE_SIZE;
  if (!/^\d{1,4}$/.test(raw)) return DEFAULT_PAGE_SIZE;
  const value = Number(raw);
  if (value < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(value, MAX_PAGE_SIZE);
}

/** The cursor is `<date>|<id>`: the row the next page resumes after. */
function parseCursor(raw: string | undefined): TxnCursor | null {
  if (!raw) return null;
  const separator = raw.lastIndexOf("|");
  if (separator <= 0) return null;
  const date = raw.slice(0, separator);
  const id = Number(raw.slice(separator + 1));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return { date, id };
}

function encodeCursor(cursor: TxnCursor): string {
  return `${cursor.date}|${cursor.id}`;
}

/**
 * Resolves a `?category=<key>` filter against the profile's categories. Returns undefined when
 * no filter is asked for, null when the key is unknown (the caller answers 400), or the id.
 */
function readCategory(categories: { id: number; key: string }[], raw: string | undefined): number | null | undefined {
  if (raw === undefined || raw === "") return undefined;
  return categories.find((c) => c.key === raw)?.id ?? null;
}

ledgerRoute.get("/", async (c) => {
  const userId = c.var.userId;
  if (userId === null) return c.json({ error: "no profile" }, 409);
  try {
    const db = c.var.db;
    const today = resolveToday(c.req.query("today"));
    if (today === null) return c.json({ error: "today must be YYYY-MM-DD" }, 400);

    const parsed = readWindow(c.req.query("year"), c.req.query("month"));
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);

    const user = await getUser(db, userId);
    await ensureSalary(db, userId, cycleFor(today, user.payDay));

    const limit = parsePageSize(c.req.query("limit"));
    const cursor = parseCursor(c.req.query("cursor"));
    const categories = await getCategories(db, userId);
    const categoryId = readCategory(categories, c.req.query("category"));
    if (categoryId === null) return c.json({ error: "unknown category" }, 400);
    const page = await listTxnsPage(db, userId, parsed.window.from, parsed.window.to, { limit, cursor, categoryId });
    const catMap = Object.fromEntries(categories.map((cat) => [cat.id, cat]));
    const attributions = await installmentAttributions(db, userId);
    const debts = await debtAttributions(db, userId);
    return c.json({
      rows: ledgerRows(page.rows, catMap, attributions, debts),
      nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null,
    });
  } catch (e) {
    console.error("ledger failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not load ledger" }, 500);
  }
});

/**
 * Totals over the ledger window, and the same totals per calendar year and per calendar month.
 *
 * The ledger screens show a summary strip and a list of periods. Both are aggregates over every
 * record in the window, so they are computed in the database: the browser cannot derive them
 * from one page of rows.
 */
ledgerRoute.get("/summary", async (c) => {
  const userId = c.var.userId;
  if (userId === null) return c.json({ error: "no profile" }, 409);
  try {
    const parsed = readWindow(c.req.query("year"), c.req.query("month"));
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);
    const categories = await getCategories(c.var.db, userId);
    const categoryId = readCategory(categories, c.req.query("category"));
    if (categoryId === null) return c.json({ error: "unknown category" }, 400);
    return c.json(await ledgerTotals(c.var.db, userId, parsed.window.from, parsed.window.to, categoryId));
  } catch (e) {
    console.error("ledger summary failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not load ledger summary" }, 500);
  }
});
