import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { getDb } from "../../db/client";
import { detectRecurring } from "@masroof/domain/recurring";
import { safeToSpend } from "@masroof/domain/formulas";
import { currentUserId, NoProfileError } from "../../lib/session";
import { todayCairo } from "../../lib/today";
import { getFindings } from "../../services/coach";
import { buildSnapshot } from "../../services/ledger";

export const insightsRoute = new Hono<AppEnv>();

insightsRoute.get("/", async (c) => {
  try {
    const db = await getDb();
    const userId = await currentUserId(db);
    const today = c.req.query("today") ?? todayCairo();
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
    if (e instanceof NoProfileError) return c.json({ error: "no profile" }, 409);
    console.error("insights failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not load insights" }, 500);
  }
});
