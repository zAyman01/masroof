import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { categoryTotals } from "@masroof/domain/aggregates";
import { safeToSpend } from "@masroof/domain/formulas";
import { cycleHistory, dailySeries } from "@masroof/domain/series";
import { resolveToday } from "../../lib/today";
import { buildSnapshot, ledgerRows } from "@/services/ledger";
import { installmentAttributions } from "@/services/installments";
import { debtAttributions } from "@/services/debts";

export const dashboardRoute = new Hono<AppEnv>();

dashboardRoute.get("/", async (c) => {
  const userId = c.var.userId;
  if (userId === null) return c.json({ error: "no profile" }, 409);
  try {
    const db = c.var.db;
    const today = resolveToday(c.req.query("today"));
    if (today === null) return c.json({ error: "today must be YYYY-MM-DD" }, 400);
    const snapshot = await buildSnapshot(db, userId, today);
    const sts = safeToSpend(snapshot);
    const { cycle, txns } = snapshot.current;
    return c.json({
      today,
      cycle,
      safeToSpend: sts,
      categoryTotals: categoryTotals(txns, snapshot.categories),
      ledgerRows: ledgerRows(
        txns,
        snapshot.categories,
        await installmentAttributions(db, userId),
        await debtAttributions(db, userId),
      ),
      daily: dailySeries(snapshot),
      history: cycleHistory(snapshot),
    });
  } catch (e) {
    console.error("dashboard failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not load dashboard" }, 500);
  }
});
