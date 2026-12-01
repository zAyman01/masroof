import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { getDb } from "../../db/client";
import { currentUserId, NoProfileError } from "../../lib/session";
import { todayCairo } from "../../lib/today";
import { buildSnapshot } from "../../services/ledger";

export const ledgerRoute = new Hono<AppEnv>();

ledgerRoute.get("/", async (c) => {
  try {
    const db = await getDb();
    const userId = await currentUserId(db);
    const today = c.req.query("today") ?? todayCairo();
    const s = await buildSnapshot(db, userId, today);
    const txns = [...s.current.txns, ...s.past.flatMap((p) => p.txns)];
    const rows = [...txns]
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
      .map((t) => {
        const cat = s.categories[t.categoryId];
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
    return c.json({ rows });
  } catch (e) {
    if (e instanceof NoProfileError) return c.json({ error: "no profile" }, 409);
    console.error("ledger failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not load ledger" }, 500);
  }
});
