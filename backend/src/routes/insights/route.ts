import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { detectRecurring } from "@masroof/domain/recurring";
import { safeToSpend } from "@masroof/domain/formulas";
import { resolveToday } from "../../lib/today";
import { getFindings } from "../../services/coach";
import { buildSnapshot } from "../../services/ledger";

export const insightsRoute = new Hono<AppEnv>();

insightsRoute.get("/", async (c) => {
  const userId = c.var.userId;
  if (userId === null) return c.json({ error: "no profile" }, 409);
  try {
    const db = c.var.db;
    const today = resolveToday(c.req.query("today"));
    if (today === null) return c.json({ error: "today must be YYYY-MM-DD" }, 400);
    const coach = await getFindings(db, userId, today);
    const snapshot = await buildSnapshot(db, userId, today);
    return c.json({
      today,
      suppressed: coach.suppressed,
      findings: coach.findings,
      targets: coach.targets,
      categories: Object.values(snapshot.categories),
      safePerDay: safeToSpend(snapshot).safePerDay,
      recurring: detectRecurring(snapshot),
    });
  } catch (e) {
    console.error("insights failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not load insights" }, 500);
  }
});
