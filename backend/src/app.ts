import { assistantActionsRoute } from "./routes/assistant-actions/route";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { except } from "hono/combine";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { CONFIG } from "@masroof/domain/config";
import { getDb as defaultGetDb, type Db } from "./db/client";
import { sweepExpired } from "./db/sweep";
import { provideDb, requireAuth, resolveUser, type AppEnv } from "./auth/middleware";
import { originsFromEnv } from "./auth/origins";
import { sessionVerifier, type VerifyToken } from "./auth/verify";
import { authOriginGuard, authRoute } from "./routes/auth/route";
import { agentRoute } from "./routes/agent/route";
import { categoriesRoute } from "./routes/categories/route";
import { channelTransfersRoute } from "./routes/channel-transfers/route";
import { dashboardRoute } from "./routes/dashboard/route";
import { debtsRoute } from "./routes/debts/route";
import { entriesRoute } from "./routes/entries/route";
import { evidenceRoute } from "./routes/evidence/route";
import { transcribeRoute } from "./routes/transcribe/route";
import { findingsRoute } from "./routes/findings/route";
import { goalsRoute } from "./routes/goals/route";
import { affordability } from "./services/affordability";
import { resolveToday } from "./lib/today";
import { installmentsRoute } from "./routes/installments/route";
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

export { originsFromEnv };

/**
 * Routes that answer without a session. The auth endpoints have to be reachable before anyone is
 * signed in; /api/auth/session is not listed, so it stays behind the normal auth chain.
 */
const PUBLIC_API_PATHS = [
  "/api/auth/signin",
  "/api/auth/signup",
  "/api/auth/resend",
  "/api/auth/recovery",
  "/api/auth/confirm",
  "/api/auth/reset",
  "/api/auth/refresh",
  "/api/auth/signout",
];

/** Builds the Hono app. Public: /health. Every /api route needs a session. */
export function createApp(opts: AppOptions = {}) {
  const getDb = opts.getDb ?? (() => defaultGetDb());
  // Created on first authed request, so /health needs no JWT_SECRET at boot and tests can
  // inject their own verifier.
  let verifier = opts.verify;
  const getVerify = () => (verifier ??= sessionVerifier(getDb));

  const app = new Hono<AppEnv>();
  const allowedOrigins = opts.origins ?? originsFromEnv();
  // Every request carries an id, so a report from a user can be tied to the lines in the log.
  app.use("*", requestId());
  app.use(
    "*",
    async (c, next) => {
      const started = Date.now();
      await next();
      // One structured line per request. The plain-text logger this replaced could not be read
      // by a log aggregator, and carried no way to tie a line to a request.
      console.log(
        JSON.stringify({
          level: "info",
          time: new Date().toISOString(),
          method: c.req.method,
          path: new URL(c.req.url).pathname,
          status: c.res.status,
          durationMs: Date.now() - started,
          requestId: c.get("requestId"),
        }),
      );
    },
  );
  // The API answers JSON and never renders a document, so it can afford the strictest policy.
  // The static site carries its own headers (see render.yaml): a static export drops the
  // `headers()` block in next.config.ts, which is why the two live in different places.
  app.use(
    "*",
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
      },
      strictTransportSecurity: "max-age=31536000; includeSubDomains",
      xFrameOptions: "DENY",
      referrerPolicy: "no-referrer",
      permissionsPolicy: { camera: [], microphone: [], geolocation: [] },
    }),
  );
  // Authenticated responses carry the user's financial data: they must never sit in a shared or
  // intermediary cache. Set before the handler runs; a handler that sets its own Cache-Control
  // (the public category list) overrides this, because `c.header()` replaces the value.
  app.use("/api/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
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
      allowHeaders: ["Content-Type", "Idempotency-Key"],
      // Without this the browser cannot read `Retry-After` on a cross-origin 429, so a client
      // that respects the header would not know when to retry.
      exposeHeaders: ["Retry-After"],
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
  // The Telegram webhook lives outside /api/*, so it needs its own body cap. A holder of the
  // webhook secret could otherwise post an arbitrarily large JSON body.
  app.use(
    "/telegram/*",
    bodyLimit({
      maxSize: 1024 * 1024,
      onError: (c) => c.json({ error: "payload too large" }, 413),
    }),
  );
  app.get("/health", (c) => c.json({ ok: true }));
  // The shallow health check answers whether the process is up. This one answers whether it can
  // actually serve: a process with a dead database pool is not healthy.
  app.get("/health/deep", async (c) => {
    try {
      await defaultGetDb();
      return c.json({ ok: true, db: "up" });
    } catch (e) {
      console.error("health check failed", e instanceof Error ? e.name : typeof e, c.get("requestId"));
      return c.json({ ok: false, db: "down" }, 503);
    }
  });

  app.use("/telegram/*", provideDb(getDb));
  app.use("/api/*", provideDb(getDb));
  // Housekeeping runs from the request path: there is no scheduler on this hosting tier, and the
  // append-only tables would otherwise grow forever. It runs after the response is sent.
  //
  // Registered after `provideDb` on purpose. The CORS middleware answers a preflight with a 204
  // and never calls the rest of the chain, so a sweep placed earlier would run without a
  // database and fail on every preflight.
  app.use("/api/*", async (c, next) => {
    await next();
    const db = c.var.db as Db | undefined;
    if (db) void sweepExpired(db).catch(() => undefined);
  });
  app.use("/api/auth/*", authOriginGuard(allowedOrigins));
  app.use("/api/*", except(PUBLIC_API_PATHS, requireAuth(getVerify, allowedOrigins)));
  // Runs on every /api path, including the public ones, so `c.var.userId` is always a number
  // or null and never undefined. See resolveUser.
  app.use("/api/*", resolveUser);

  app.route("/api/auth", authRoute);
  app.route("/api/profile", profileRoute);
  app.route("/api/recurring-channel-splits", recurringChannelSplitsRoute);
  app.route("/api/settings", settingsRoute);
  app.route("/api/spending-channels", spendingChannelsRoute);
  app.route("/api/telegram", telegramApiRoute);
  app.route("/api/parse", parseRoute);
  app.route("/api/goals", goalsRoute);
  app.get("/api/installments/affordability", async (c) => {
    if (c.var.userId == null) return c.json({ error: "Unauthorized" }, 401);
    const date = resolveToday(c.req.query("today"));
    if (!date) return c.json({ error: "Invalid date" }, 400);
    return c.json(await affordability(c.var.db, c.var.userId, date));
  });
  app.route("/api/installments", installmentsRoute);
  app.route("/api/debts", debtsRoute);
  app.route("/api/targets", targetsRoute);
  app.route("/api/findings", findingsRoute);
  app.route("/api/entries", entriesRoute);
  app.route("/api/evidence", evidenceRoute);
  app.route("/api/transcribe", transcribeRoute);
  app.route("/api/agent", agentRoute);
  app.route("/api/assistant-actions", assistantActionsRoute);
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
      JSON.stringify({
        level: "error",
        time: new Date().toISOString(),
        message: err instanceof Error ? `${err.name}: ${err.message}` : typeof err,
        requestId: c.get("requestId"),
        path: new URL(c.req.url).pathname,
      }),
    );
    return c.json({ error: "internal error" }, 500);
  });
  return app;
}
