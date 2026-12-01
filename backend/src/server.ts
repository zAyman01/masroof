import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { closeDb, getDb } from "./db/client";
import { agentRoute } from "./routes/agent/route";
import { categoriesRoute } from "./routes/categories/route";
import { dashboardRoute } from "./routes/dashboard/route";
import { entriesRoute } from "./routes/entries/route";
import { findingsRoute } from "./routes/findings/route";
import { goalsRoute } from "./routes/goals/route";
import { insightsRoute } from "./routes/insights/route";
import { ledgerRoute } from "./routes/ledger/route";
import { parseRoute } from "./routes/parse/route";
import { profileRoute } from "./routes/profile/route";
import { settingsRoute } from "./routes/settings/route";

const app = new Hono();

app.use("*", logger());
app.use("/api/*", cors({ origin: "*" }));

app.get("/health", (c) => c.json({ ok: true }));

app.route("/api/profile", profileRoute);
app.route("/api/settings", settingsRoute);
app.route("/api/parse", parseRoute);
app.route("/api/goals", goalsRoute);
app.route("/api/findings", findingsRoute);
app.route("/api/entries", entriesRoute);
app.route("/api/agent", agentRoute);
app.route("/api/categories", categoriesRoute);
app.route("/api/dashboard", dashboardRoute);
app.route("/api/ledger", ledgerRoute);
app.route("/api/insights", insightsRoute);

app.notFound((c) => c.json({ error: "not found" }, 404));
app.onError((err, c) => {
  console.error("unhandled backend error", err instanceof Error ? err.name : typeof err);
  return c.json({ error: "internal error" }, 500);
});

const port = Number(process.env.PORT ?? 3001);

async function main() {
  await getDb();
  const server = serve({ fetch: app.fetch, port }, (info) => {
    console.log(`Masroof backend listening on http://localhost:${info.port}`);
  });

  const shutdown = async () => {
    server.close();
    await closeDb();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

export type AppType = typeof app;
