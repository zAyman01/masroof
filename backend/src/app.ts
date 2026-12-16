import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { except } from "hono/combine";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { CONFIG } from "@masroof/domain/config";
import { getDb as defaultGetDb, type Db } from "./db/client";
import { provideDb, requireAuth, resolveUser, type AppEnv, type RefreshSession } from "./auth/middleware";
import { originsFromEnv } from "./auth/origins";
import { supabaseVerifier, type VerifyToken } from "./auth/verify";
import { authOriginGuard, authRoute } from "./routes/auth/route";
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
  refresh?: RefreshSession;
};

export { originsFromEnv };

/**
 * Routes that answer without a session. The auth endpoints have to be reachable before anyone is
 * signed in; /api/auth/session is not listed, so it stays behind the normal auth chain.
 */
const PUBLIC_API_PATHS = [
  "/api/categories",
  "/api/categories/*",
  "/api/auth/signin",
  "/api/auth/signup",
  "/api/auth/resend",
  "/api/auth/recovery",
  "/api/auth/confirm",
  "/api/auth/reset",
  "/api/auth/signout",
];

/** Builds the Hono app. Public: /health and /api/categories. Every other /api route needs a session. */
export function createApp(opts: AppOptions = {}) {
  const getDb = opts.getDb ?? (() => defaultGetDb());
  // Created on first authed request, so /health and tests need no SUPABASE_URL.
  let verifier = opts.verify;
  const getVerify = () => (verifier ??= supabaseVerifier());

  const app = new Hono<AppEnv>();
  const allowedOrigins = opts.origins ?? originsFromEnv();
  app.use("*", logger());
  app.use("/api/*", compress());
  app.use(
    "/api/*",
    cors({
      origin: allowedOrigins,
      // The browser sends the session cookie on cross-origin API calls, so the response has to
      // allow credentials. Without this the browser silently drops the cookie.
      credentials: true,
      // Cache the preflight so the browser does not pay for it on every request.
      maxAge: 86_400,
      allowHeaders: ["Content-Type"],
    }),
  );
  // CSRF is prevented structurally: the API only accepts JSON bodies (a cross-site form post cannot
  // set application/json without a preflight), the CORS allowlist gates that preflight, the
  // session cookie is SameSite=Lax, and cookie-authenticated requests must carry an allowlisted
  // Origin. Hono's csrf() middleware is not used: it only guards form-encoded bodies.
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
  app.use("/api/auth/*", authOriginGuard(allowedOrigins));
  app.use("/api/*", except(PUBLIC_API_PATHS, requireAuth(getVerify, opts.refresh, allowedOrigins)));
  app.use("/api/*", except(PUBLIC_API_PATHS, resolveUser));

  app.route("/api/auth", authRoute);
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
    // A thrown HTTPException keeps its status; anything else is a genuine internal error.
    if (err instanceof HTTPException) return err.getResponse();
    console.error(
      "unhandled backend error",
      err instanceof Error ? `${err.name}: ${err.message}` : typeof err,
    );
    return c.json({ error: "internal error" }, 500);
  });
  return app;
}
