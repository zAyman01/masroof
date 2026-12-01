import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { getDb } from "../../db/client";
import { categoryTotals } from "@masroof/domain/aggregates";
import { safeToSpend } from "@masroof/domain/formulas";
import { currentUserId, NoProfileError } from "../../lib/session";
import { todayCairo } from "../../lib/today";
import { buildSnapshot } from "../../services/ledger";

export const dashboardRoute = new Hono<AppEnv>();

dashboardRoute.get("/", async (c) => {
  try {
    const db = await getDb();
    const userId = await currentUserId(db);
    const today = c.req.query("today") ?? todayCairo();
    const snapshot = await buildSnapshot(db, userId, today);
    const sts = safeToSpend(snapshot);
    const { cycle, txns } = snapshot.current;
    return c.json({
      today,
      cycle,
      safeToSpend: sts,
      categoryTotals: categoryTotals(txns, snapshot.categories),
      ledgerRows: ledgerRows(txns, snapshot.categories),
    });
  } catch (e) {
    if (e instanceof NoProfileError) return c.json({ error: "no profile" }, 409);
    console.error("dashboard failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not load dashboard" }, 500);
  }
});

function ledgerRows(txns: any[], categories: Record<number, any>) {
  return [...txns]
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .map((t) => {
      const cat = categories[t.categoryId];
      return {
        id: t.id,
        date: t.date,
        amount: t.amount,
        type: t.type,
        nature: t.nature,
        categoryKey: cat?.key ?? "",
        nameAr: cat?.nameAr ?? "",
        nameEn: cat?.nameEn ?? "",
        note: t.note,
        merchantNorm: t.merchantNorm,
      };
    });
}
