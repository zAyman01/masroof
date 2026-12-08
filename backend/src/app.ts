import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { except } from "hono/combine";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { CONFIG } from "@masroof/domain/config";
import { getDb as defaultGetDb, type Db } from "./db/client";
import { provideDb, requireAuth, resolveUser, type AppEnv } from "./auth/middleware";
import { supabaseVerifier, type VerifyToken } from "./auth/verify";
import { agentRoute } from "./routes/agent/route";
import { categoriesRoute } from "./routes/categories/route";
import { channelTransfersRoute } from "./routes/channel-transfers/route";
import { dashboardRoute } from "./routes/dashboard/route";
import { entriesRoute } from "./routes/entries/route";
import { evidenceRoute } from "./routes/evidence/route";
import { transcribeRoute } from "./routes/transcribe/route";
import { findingsRoute } from "./routes/findings/route";
import { goalsRoute } from "./routes/goals/route";
import { insightsRoute } from "./routes/insights/route";
import { ledgerRoute } from "./routes/ledger/route";
import { parseRoute } from "./routes/parse/route";
import { profileRoute } from "./routes/profile/route";
import { recurringChannelSplitsRoute } from "./routes/recurring-channel-splits/route";
import { settingsRoute } from "./routes/settings/route";
import { spendingChannelsRoute } from "./routes/spending-channels/route";
import { targetsRoute } from "./routes/targets/route";
import { telegramApiRoute, telegramRoute } from "./routes/telegram/route";

export type AppOptions = {
  getDb?: () => Promise<Db>;
  verify?: VerifyToken;
  origins?: string[];
};

export function originsFromEnv(value = process.env.FRONTEND_ORIGINS): string[] {
  const list = (value ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  return list.length > 0 ? list : ["http://localhost:3000"];
}

/** Builds the Hono app. Public: /health and /api/categories. Every other /api route needs a Bearer token. */
export function createApp(opts: AppOptions = {}) {
  const getDb = opts.getDb ?? (() => defaultGetDb());
  // Created on first authed request, so /health and tests need no SUPABASE_URL.
  let verifier = opts.verify;
  const getVerify = () => (verifier ??= supabaseVerifier());

  const app = new Hono<AppEnv>();
  app.use("*", logger());
  app.use("/api/*", compress());
  app.use("/api/*", cors({ origin: opts.origins ?? originsFromEnv() }));
  // Largest legitimate body is a receipt image (10 MB) or an audio upload (5 MB); each route
  // still enforces its own exact cap below this outer guard.
  app.use(
    "/api/*",
    bodyLimit({
      maxSize: Math.max(CONFIG.capture.maxAudioBytes, CONFIG.capture.maxImageBytes) + 64 * 1024,
      onError: (c) => c.json({ error: "payload too large" }, 413),
    }),
  );
  app.get("/health", (c) => c.json({ ok: true }));

  app.use("/telegram/*", provideDb(getDb));
  app.use("/api/*", provideDb(getDb));
  const isPublic = ["/api/categories", "/api/categories/*"];
  app.use("/api/*", except(isPublic, requireAuth(getVerify)));
  app.use("/api/*", except(isPublic, resolveUser));

  app.route("/api/profile", profileRoute);
  app.route("/api/recurring-channel-splits", recurringChannelSplitsRoute);
  app.route("/api/settings", settingsRoute);
  app.route("/api/spending-channels", spendingChannelsRoute);
  app.route("/api/telegram", telegramApiRoute);
  app.route("/api/parse", parseRoute);
  app.route("/api/goals", goalsRoute);
  app.route("/api/targets", targetsRoute);
  app.route("/api/findings", findingsRoute);
  app.route("/api/entries", entriesRoute);
  app.route("/api/evidence", evidenceRoute);
  app.route("/api/transcribe", transcribeRoute);
  app.route("/api/agent", agentRoute);
  app.route("/api/categories", categoriesRoute);
  app.route("/api/channel-transfers", channelTransfersRoute);
  app.route("/api/dashboard", dashboardRoute);
  app.route("/api/ledger", ledgerRoute);
  app.route("/api/insights", insightsRoute);
  app.route("/telegram", telegramRoute);

  app.notFound((c) => c.json({ error: "not found" }, 404));
  app.onError((err, c) => {
    console.error("unhandled backend error", err instanceof Error ? err.name : typeof err);
    return c.json({ error: "internal error" }, 500);
  });
  return app;
}
