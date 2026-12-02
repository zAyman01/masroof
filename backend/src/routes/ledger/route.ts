import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { getCategories } from "../../db/categories";
import { ensureSalary, getUser, listTxns } from "../../db/repo";
import { cycleFor } from "@masroof/domain/cycle";
import { resolveToday } from "../../lib/today";
import { ledgerRows } from "../../services/ledger";

export const ledgerRoute = new Hono<AppEnv>();

const YEAR_RE = /^\d{4}$/;
const MONTH_RE = /^(0[1-9]|1[0-2])$/;

ledgerRoute.get("/", async (c) => {
  const userId = c.var.userId;
  if (userId === null) return c.json({ error: "no profile" }, 409);
  try {
    const db = c.var.db;
    const today = resolveToday(c.req.query("today"));
    if (today === null) return c.json({ error: "today must be YYYY-MM-DD" }, 400);

    const year = c.req.query("year");
    const month = c.req.query("month");
    if (year !== undefined && !YEAR_RE.test(year)) {
      return c.json({ error: "year must be YYYY" }, 400);
    }
    if (month !== undefined) {
      if (year === undefined) return c.json({ error: "month requires year" }, 400);
      if (!MONTH_RE.test(month)) return c.json({ error: "month must be 01-12" }, 400);
    }

    const user = await getUser(db, userId);
    await ensureSalary(db, userId, cycleFor(today, user.payDay));

    const from = year ? (month ? `${year}-${month}-01` : `${year}-01-01`) : "0000-01-01";
    const to = year ? (month ? `${year}-${month}-31` : `${year}-12-31`) : "9999-12-31";
    const [txns, categories] = await Promise.all([
      listTxns(db, userId, from, to),
      getCategories(db),
    ]);
    const catMap = Object.fromEntries(categories.map((cat) => [cat.id, cat]));
    return c.json({ rows: ledgerRows(txns, catMap) });
  } catch (e) {
    console.error("ledger failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not load ledger" }, 500);
  }
});
