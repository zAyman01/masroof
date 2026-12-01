import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { resolveToday } from "../../lib/today";
import { buildSnapshot, ledgerRows } from "../../services/ledger";

export const ledgerRoute = new Hono<AppEnv>();

ledgerRoute.get("/", async (c) => {
  const userId = c.var.userId;
  if (userId === null) return c.json({ error: "no profile" }, 409);
  try {
    const db = c.var.db;
    const today = resolveToday(c.req.query("today"));
    if (today === null) return c.json({ error: "today must be YYYY-MM-DD" }, 400);
    const s = await buildSnapshot(db, userId, today);
    const txns = [...s.current.txns, ...s.past.flatMap((p) => p.txns)];
    return c.json({ rows: ledgerRows(txns, s.categories) });
  } catch (e) {
    console.error("ledger failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not load ledger" }, 500);
  }
});
