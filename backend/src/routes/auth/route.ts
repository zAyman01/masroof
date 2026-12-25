import { Hono } from "hono";
import type { Context, Next } from "hono";
import { getCookie } from "hono/cookie";
import { z } from "zod";
import type { AppEnv } from "../../auth/middleware";
import type { AuthTokenPurpose } from "../../db/types";
import { isProduction } from "../../auth/env";
import { consumeEmailToken, issueEmailToken } from "../../auth/email-tokens";
import { resendSender, type EmailSender } from "../../auth/email/send";
import { buildAuthEmail, normalizeEmailLang } from "../../auth/email/templates";
import { checkPasswordBreached } from "../../auth/hibp";
import { verifyAccessToken } from "../../auth/jwt";
import { isAllowedOrigin } from "../../auth/origins";
import { hashPassword, validateNewPassword, verifyDummyPassword, verifyPassword } from "../../auth/password";
import { checkAuthRateLimit, extractClientIp } from "../../auth/rate-limit";
import {
  clearRecoveryCookie,
  readRecoveryState,
  readRecoveryTokens,
  RECOVERY_COOKIE,
  setRecoveryCookie,
} from "../../auth/recovery";
import { safeNext } from "../../auth/safe-next";
import { clearSessionCookies, needsRefresh, readSessionTokens, setSessionCookies } from "../../auth/session";
import {
  createSession,
  familyIdForRefreshToken,
  isSessionActive,
  revokeAccountSessions,
  revokeSessionByRefreshToken,
  rotateSession,
  sessionByRefreshToken,
} from "../../auth/sessions";
import { hashToken, newId } from "../../auth/tokens";
import { getUser } from "../../db/repo";

export const authRoute = new Hono<AppEnv>();

/** The frontend language cookie; Arabic is the default and English is explicit. */
const LANG_COOKIE = "masroof-lang";

const REFRESH_GRACE_MS = 60_000;
const refreshes = new Map<string, Promise<{ ok: true; tokens: { accessToken: string; refreshToken: string } } | { ok: false }>>();
const recentRefreshes = new Map<string, { tokens: { accessToken: string; refreshToken: string }; until: number }>();

function pruneRecentRefreshes(nowMs = Date.now()) {
  for (const [key, value] of recentRefreshes) {
    if (value.until <= nowMs) recentRefreshes.delete(key);
  }
}

/**
 * The auth endpoints mint sessions, so a state-changing call to them must come from an allowed
 * browser origin. That closes login CSRF: an attacker's page cannot sign the victim into the
 * attacker's account. Bearer-authenticated callers are exempt so non-browser clients still work.
 *
 * Installed by the app so it shares the one allowlist with CORS and the auth middleware.
 */
export function authOriginGuard(allowedOrigins: string[]) {
  return async (c: Context, next: Next) => {
    if (c.req.method === "GET" || c.req.method === "HEAD") {
      await next();
      return;
    }
    const hasBearer = /^Bearer\s+(\S+)$/i.test(c.req.header("authorization") ?? "");
    if (!hasBearer && !isAllowedOrigin(c.req.header("origin"), allowedOrigins)) {
      return c.json({ ok: false, reason: "forbidden" }, 403);
    }
    await next();
  };
}

/** The frontend origin the API links back to. Mirrors the frontend's own `appOrigin()`. */
export function appOrigin(): string {
  // APP_ORIGIN only. The old fallback read NEXT_PUBLIC_APP_URL, a frontend build variable, from
  // the server process: a value the frontend controls decided where a password-reset link pointed.
  const raw = process.env.APP_ORIGIN?.trim() || "";
  if (!raw) {
    if (isProduction()) throw new Error("APP_ORIGIN must be set in production");
    return "http://localhost:3000";
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("APP_ORIGIN must be a valid http(s) URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("APP_ORIGIN must use http or https");
  }
  return parsed.origin;
}

function buildConfirmUrl(extra: Record<string, string> = {}): string {
  const url = new URL("/auth/confirm", appOrigin());
  for (const [k, v] of Object.entries(extra)) {
    if (v) url.searchParams.set(k, v);
  }
  return url.toString();
}

function clientIp(c: { req: { header(name: string): string | undefined } }): string {
  return extractClientIp({ get: (name: string) => c.req.header(name) ?? null });
}

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

function sessionContext(c: Context) {
  return { userAgent: c.req.header("user-agent") ?? null, ip: clientIp(c) };
}

/** First-party sender, created once per process. Tests replace the module. */
let cachedSender: EmailSender | null = null;
function emailSender(): EmailSender {
  return (cachedSender ??= resendSender());
}

/** Normalized email: trimmed and lower-cased, so `A@B.com` and `a@b.com` are one account. */
function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function messageLang(c: Context, bodyLang?: string): string {
  return normalizeEmailLang(bodyLang ?? getCookie(c, LANG_COOKIE));
}

function isUniqueViolation(e: unknown): boolean {
  return (e as { code?: unknown } | null)?.code === "P2002";
}

/**
 * Sends one single-use link. Verification links carry `type=verify_email`; recovery links carry
 * `type=recovery` + `flow=recovery` so the confirmation page presents the reset copy and the API
 * isolates the session until the new password is saved.
 */
async function sendLinkEmail(
  c: Context,
  input: {
    kind: "verify_email" | "reset_password";
    to: string;
    token: string;
    lang: string;
    next?: string;
  },
): Promise<void> {
  const extra: Record<string, string> =
    input.kind === "reset_password"
      ? { token_hash: input.token, type: "recovery", flow: "recovery" }
      : { token_hash: input.token, type: "verify_email", ...(input.next ? { next: input.next } : {}) };
  const url = buildConfirmUrl(extra);
  const built = buildAuthEmail({ kind: input.kind, lang: input.lang, url, origin: appOrigin() });
  await emailSender()({ to: input.to, subject: built.subject, html: built.html, text: built.text });
}

const emailSchema = z.email().max(254);
const signInPasswordSchema = z.string().min(1).max(256);
const langField = z.string().max(16).optional();

const signInBody = z.object({ email: z.string(), password: z.string() });
const signUpBody = z.object({
  email: z.string(),
  password: z.string(),
  confirmPassword: z.string(),
  next: z.string().optional(),
  lang: langField,
});
const emailBody = z.object({ email: z.string(), next: z.string().optional(), lang: langField });
const confirmBody = z.object({
  tokenHash: z.string().max(512).optional(),
  type: z.string().max(32).optional(),
  code: z.string().max(512).optional(),
  flow: z.string().max(32).optional(),
  next: z.string().optional(),
});
const resetBody = z.object({ password: z.string(), confirmPassword: z.string() });
const changePasswordBody = z.object({
  currentPassword: z.string().min(1).max(256),
  password: z.string(),
  confirmPassword: z.string(),
});

function normalizeNextParam(next?: string): string | undefined {
  if (!next) return undefined;
  const safe = safeNext(next);
  return safe === "/" ? undefined : safe;
}

/** Maps an emailed link `type` (ours or a legacy Supabase label) to our token purpose. */
function purposeForType(type: string): AuthTokenPurpose | null {
  switch (type) {
    case "verify_email":
    case "email":
    case "signup":
    case "magiclink":
    case "invite":
    case "email_change":
      return "verify_email";
    case "reset_password":
    case "recovery":
      return "reset_password";
    default:
      return null;
  }
}

/**
 * Email + password sign-in. Returns typed failure reasons; the password is verified before
 * `email_not_confirmed` is disclosed, so the response leaks no account existence on a bad guess.
 */
authRoute.post("/signin", async (c) => {
  const parsed = signInBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ ok: false, reason: "invalid_request" }, 400);

  const email = emailSchema.safeParse(normalizeEmail(parsed.data.email));
  if (!email.success) return c.json({ ok: false, reason: "invalid_email" }, 400);
  const password = signInPasswordSchema.safeParse(parsed.data.password);
  if (!password.success) return c.json({ ok: false, reason: "invalid_password" }, 400);

  const limit = await checkAuthRateLimit(c.var.db, { action: "sign_in", email: email.data, ip: clientIp(c) });
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSec));
    return c.json({ ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec }, 429);
  }

  try {
    const account = await c.var.db.getAuthAccountByEmail(email.data);
    if (!account) {
      // Burn the same argon2 work a real check does, so a missing account is not faster.
      await verifyDummyPassword(password.data);
      return c.json({ ok: false, reason: "invalid_credentials" }, 400);
    }
    if (!(await verifyPassword(account.passwordHash, password.data))) {
      return c.json({ ok: false, reason: "invalid_credentials" }, 400);
    }
    if (account.emailVerifiedAt === null) {
      return c.json({ ok: false, reason: "email_not_confirmed" }, 400);
    }
    const tokens = await createSession(c.var.db, account.id, sessionContext(c));
    setSessionCookies(c, tokens);
    clearRecoveryCookie(c);
    return c.json({ ok: true });
  } catch (e) {
    console.error("signin failed:", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "failed" }, 400);
  }
});

/** Self-service email + password sign-up with strict anti-enumeration. */
authRoute.post("/signup", async (c) => {
  const parsed = signUpBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ ok: false, reason: "invalid_request" }, 400);

  const email = emailSchema.safeParse(normalizeEmail(parsed.data.email));
  if (!email.success) return c.json({ ok: false, reason: "invalid_email" }, 400);

  const pwCheck = validateNewPassword(parsed.data.password, parsed.data.confirmPassword);
  if (pwCheck !== "ok") return c.json({ ok: false, reason: pwCheck }, 400);

  const limit = await checkAuthRateLimit(c.var.db, { action: "sign_up", email: email.data, ip: clientIp(c) });
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSec));
    return c.json({ ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec }, 429);
  }

  const breach = await checkPasswordBreached(parsed.data.password);
  if (breach === "breached") return c.json({ ok: false, reason: "password_breached" }, 400);
  if (breach === "unavailable") console.error("hibp unavailable; allowing signup password");

  try {
    // Hash before the lookup so an existing address costs the same work as a new one.
    const passwordHash = await hashPassword(parsed.data.password);
    const existing = await c.var.db.getAuthAccountByEmail(email.data);
    if (existing) {
      // Anti-enumeration: a duplicate sign-up answers exactly like a fresh one.
      return c.json({ ok: true, confirmed: false });
    }

    const accountId = newId();
    try {
      await c.var.db.createAuthAccount({ id: accountId, email: email.data, passwordHash, nowSec: nowSec() });
    } catch (e) {
      if (isUniqueViolation(e)) return c.json({ ok: true, confirmed: false });
      throw e;
    }

    const safeNextPath = normalizeNextParam(parsed.data.next);
    const issued = await issueEmailToken(c.var.db, { authAccountId: accountId, purpose: "verify_email" });
    if (!issued.ok) {
      c.header("Retry-After", String(issued.retryAfterSec));
      return c.json({ ok: false, reason: "rate_limit", retryAfterSec: issued.retryAfterSec }, 429);
    }
    await sendLinkEmail(c, {
      kind: "verify_email",
      to: email.data,
      token: issued.token,
      lang: messageLang(c, parsed.data.lang),
      next: safeNextPath,
    });
    return c.json({ ok: true, confirmed: false });
  } catch (e) {
    console.error("signup failed:", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "failed" }, 400);
  }
});

/** Resends the confirmation email with neutral anti-enumeration responses. */
authRoute.post("/resend", async (c) => {
  const parsed = emailBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ ok: false, reason: "invalid_request" }, 400);

  const email = emailSchema.safeParse(normalizeEmail(parsed.data.email));
  if (!email.success) return c.json({ ok: false, reason: "invalid_email" }, 400);

  const limit = await checkAuthRateLimit(c.var.db, { action: "resend", email: email.data, ip: clientIp(c) });
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSec));
    return c.json({ ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec }, 429);
  }

  try {
    const account = await c.var.db.getAuthAccountByEmail(email.data);
    if (!account || account.emailVerifiedAt !== null) return c.json({ ok: true });

    const issued = await issueEmailToken(c.var.db, { authAccountId: account.id, purpose: "verify_email" });
    if (!issued.ok) {
      c.header("Retry-After", String(issued.retryAfterSec));
      return c.json({ ok: false, reason: "rate_limit", retryAfterSec: issued.retryAfterSec }, 429);
    }
    await sendLinkEmail(c, {
      kind: "verify_email",
      to: account.email,
      token: issued.token,
      lang: messageLang(c, parsed.data.lang),
      next: normalizeNextParam(parsed.data.next),
    });
    return c.json({ ok: true });
  } catch (e) {
    console.error("resend failed:", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "failed" }, 400);
  }
});

/** Sends a password recovery email with strict anti-enumeration. */
authRoute.post("/recovery", async (c) => {
  const parsed = emailBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ ok: false, reason: "invalid_request" }, 400);

  const email = emailSchema.safeParse(normalizeEmail(parsed.data.email));
  if (!email.success) return c.json({ ok: false, reason: "invalid_email" }, 400);

  const limit = await checkAuthRateLimit(c.var.db, { action: "reset_request", email: email.data, ip: clientIp(c) });
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSec));
    return c.json({ ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec }, 429);
  }

  try {
    const account = await c.var.db.getAuthAccountByEmail(email.data);
    if (!account) return c.json({ ok: true });

    const issued = await issueEmailToken(c.var.db, { authAccountId: account.id, purpose: "reset_password" });
    if (!issued.ok) {
      c.header("Retry-After", String(issued.retryAfterSec));
      return c.json({ ok: false, reason: "rate_limit", retryAfterSec: issued.retryAfterSec }, 429);
    }
    await sendLinkEmail(c, {
      kind: "reset_password",
      to: account.email,
      token: issued.token,
      lang: messageLang(c, parsed.data.lang),
    });
    return c.json({ ok: true });
  } catch (e) {
    console.error("recovery failed:", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "failed" }, 400);
  }
});

/**
 * Consumes an email confirmation or password recovery token on explicit user POST action so
 * email security scanners cannot burn single-use tokens on GET prefetch. The token is single-use
 * and hashed at rest; recovery opens an isolated session that cannot reach the rest of the API.
 */
authRoute.post("/confirm", async (c) => {
  const parsed = confirmBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ ok: false, reason: "invalid_link", isRecovery: false }, 400);

  const tokenHash = parsed.data.tokenHash?.trim() ?? "";
  const rawType = parsed.data.type?.trim() ?? "";
  const purpose = purposeForType(rawType);
  const isRecovery = purpose === "reset_password" || parsed.data.flow === "recovery";
  if (!tokenHash || !purpose) return c.json({ ok: false, reason: "invalid_link", isRecovery }, 400);

  const limit = await checkAuthRateLimit(c.var.db, { action: "confirm", ip: clientIp(c) });
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSec));
    return c.json({ ok: false, reason: "rate_limit", isRecovery, retryAfterSec: limit.retryAfterSec }, 429);
  }

  try {
    const row = await consumeEmailToken(c.var.db, { token: tokenHash, purpose });
    if (!row) return c.json({ ok: false, reason: "expired_or_used", isRecovery }, 400);

    const account = await c.var.db.getAuthAccountById(row.authAccountId);
    if (!account) return c.json({ ok: false, reason: "expired_or_used", isRecovery }, 400);

    if (purpose === "reset_password") {
      // The recovery session is isolated from the rest of the API until a new password is saved.
      const tokens = await createSession(c.var.db, account.id, sessionContext(c));
      clearSessionCookies(c);
      setRecoveryCookie(c, tokens);
      return c.json({ ok: true, redirectTo: "/reset-password" });
    }

    await c.var.db.setAuthAccountEmailVerified(account.id, nowSec());
    const tokens = await createSession(c.var.db, account.id, sessionContext(c));
    clearRecoveryCookie(c);
    setSessionCookies(c, tokens);
    return c.json({ ok: true, redirectTo: normalizeNextParam(parsed.data.next) ?? "/dashboard" });
  } catch (e) {
    console.error("confirm failed:", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "failed", isRecovery }, 400);
  }
});

/** Resolves the active AuthAccount owning the recovery cookie, or null when the session is gone. */
async function recoveryAccountId(
  c: Context<AppEnv>,
  tokens: { accessToken: string; refreshToken: string },
): Promise<string | null> {
  try {
    const claims = await verifyAccessToken(tokens.accessToken);
    if (await isSessionActive(c.var.db, claims.sessionId)) return claims.authAccountId;
  } catch {
    // The 15-minute access token may have expired inside the 30-minute recovery window.
  }
  // The refresh row proves the same recovery session without rotating it (a validation error
  // must not burn the caller's session before the password is actually accepted).
  const row = await sessionByRefreshToken(c.var.db, tokens.refreshToken);
  return row?.authAccountId ?? null;
}

/**
 * Sets a new password during an active recovery session, revokes every session, and promotes
 * a fresh session so the user lands signed in.
 */
authRoute.post("/reset", async (c) => {
  const parsed = resetBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ ok: false, reason: "invalid_request" }, 400);

  const limit = await checkAuthRateLimit(c.var.db, { action: "reset_complete", ip: clientIp(c) });
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSec));
    return c.json({ ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec }, 429);
  }

  const recoveryState = readRecoveryState(c);
  const recoveryTokens = readRecoveryTokens(getCookie(c, RECOVERY_COOKIE));
  if (recoveryState !== "active" || !recoveryTokens) {
    clearSessionCookies(c);
    clearRecoveryCookie(c);
    return c.json({ ok: false, reason: "session_expired" }, 400);
  }

  const pwCheck = validateNewPassword(parsed.data.password, parsed.data.confirmPassword);
  if (pwCheck !== "ok") return c.json({ ok: false, reason: pwCheck }, 400);

  const breached = await checkPasswordBreached(parsed.data.password);
  if (breached === "breached") return c.json({ ok: false, reason: "password_breached" }, 400);
  if (breached === "unavailable") console.error("hibp unavailable; allowing reset password");

  try {
    const authAccountId = await recoveryAccountId(c, recoveryTokens);
    if (!authAccountId) {
      clearSessionCookies(c);
      clearRecoveryCookie(c);
      return c.json({ ok: false, reason: "session_expired" }, 400);
    }
    const account = await c.var.db.getAuthAccountById(authAccountId);
    if (!account) {
      clearSessionCookies(c);
      clearRecoveryCookie(c);
      return c.json({ ok: false, reason: "session_expired" }, 400);
    }

    if (await verifyPassword(account.passwordHash, parsed.data.password)) {
      return c.json({ ok: false, reason: "same_password" }, 400);
    }

    const passwordHash = await hashPassword(parsed.data.password);
    await c.var.db.updateAuthAccountPassword(account.id, passwordHash, nowSec());
    // A password reset revokes every existing session, including the recovery one.
    await revokeAccountSessions(c.var.db, account.id);

    const tokens = await createSession(c.var.db, account.id, sessionContext(c));
    setSessionCookies(c, tokens);
    clearRecoveryCookie(c);
    return c.json({ ok: true, redirectTo: "/dashboard" });
  } catch (e) {
    console.error("reset failed:", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "failed" }, 400);
  }
});

/**
 * Changes the password of the signed-in account.
 *
 * The current password is required, so a stolen session cookie on its own cannot take the
 * account over. Every other session is revoked once the password changes.
 */
authRoute.post("/password", async (c) => {
  const parsed = changePasswordBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ ok: false, reason: "invalid_request" }, 400);

  try {
    const account = await c.var.db.getAuthAccountById(c.var.authAccountId);
    if (!account) return c.json({ ok: false, reason: "failed" }, 400);

    const limit = await checkAuthRateLimit(c.var.db, {
      action: "change_password",
      email: account.email,
      ip: clientIp(c),
    });
    if (!limit.allowed) {
      c.header("Retry-After", String(limit.retryAfterSec));
      return c.json({ ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec }, 429);
    }

    const pwCheck = validateNewPassword(parsed.data.password, parsed.data.confirmPassword);
    if (pwCheck !== "ok") return c.json({ ok: false, reason: pwCheck }, 400);

    // Re-authenticate with the current password before changing it, so a stolen cookie is not
    // enough on its own.
    if (!(await verifyPassword(account.passwordHash, parsed.data.currentPassword))) {
      return c.json({ ok: false, reason: "invalid_credentials" }, 400);
    }
    if (await verifyPassword(account.passwordHash, parsed.data.password)) {
      return c.json({ ok: false, reason: "same_password" }, 400);
    }

    const breached = await checkPasswordBreached(parsed.data.password);
    if (breached === "breached") return c.json({ ok: false, reason: "password_breached" }, 400);
    if (breached === "unavailable") console.error("hibp unavailable; allowing password change");

    const passwordHash = await hashPassword(parsed.data.password);
    await c.var.db.updateAuthAccountPassword(account.id, passwordHash, nowSec());

    // The password changed: revoke every other session, sparing this browser's rotation family.
    // Prefer the verified session id (also right after middleware rotated an expired access token);
    // fall back to the presented refresh token when that session is unknown.
    let exceptFamilyId: string | undefined;
    try {
      if (c.var.authSessionId) {
        const row = await c.var.db.getAuthSessionById(c.var.authSessionId);
        if (row && row.revokedAt === null) exceptFamilyId = row.familyId;
      }
      if (!exceptFamilyId) {
        const tokens = readSessionTokens(c);
        if (tokens) exceptFamilyId = (await familyIdForRefreshToken(c.var.db, tokens.refreshToken)) ?? undefined;
      }
    } catch (e) {
      console.error("could not resolve current session family:", e instanceof Error ? e.name : typeof e);
    }
    try {
      await revokeAccountSessions(c.var.db, account.id, exceptFamilyId);
    } catch (e) {
      console.error("password change session revocation failed:", e instanceof Error ? e.name : typeof e);
    }

    return c.json({ ok: true });
  } catch (e) {
    console.error("password change failed:", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "failed" }, 400);
  }
});

/** Signs out: revokes the presented refresh token's family when one is present, clears cookies. */
authRoute.post("/signout", async (c) => {
  const tokens = readSessionTokens(c);
  if (tokens) {
    try {
      await revokeSessionByRefreshToken(c.var.db, tokens.refreshToken);
    } catch (e) {
      console.error("signout revoke failed:", e instanceof Error ? e.name : typeof e);
    }
  }
  clearSessionCookies(c);
  clearRecoveryCookie(c);
  return c.json({ ok: true });
});

async function refreshOnce(c: Context<AppEnv>, refreshToken: string) {
  pruneRecentRefreshes();
  const key = hashToken(refreshToken);
  const recent = recentRefreshes.get(key);
  if (recent && recent.until > Date.now()) return { ok: true as const, tokens: recent.tokens };
  const pending = refreshes.get(key);
  if (pending) return pending;
  const run = (async () => {
    const rotated = await rotateSession(c.var.db, refreshToken, { ...sessionContext(c), reuseGraceSec: 60 });
    if (!rotated) return { ok: false as const };
    recentRefreshes.set(key, { tokens: rotated, until: Date.now() + REFRESH_GRACE_MS });
    return { ok: true as const, tokens: rotated };
  })().finally(() => {
    if (refreshes.get(key) === run) refreshes.delete(key);
  });
  refreshes.set(key, run);
  return run;
}

/** Renews an access token. Refresh-token rotation is idempotent for a short grace window. */
authRoute.post("/refresh", async (c) => {
  const tokens = readSessionTokens(c);
  if (!tokens) return c.json({ ok: false, reason: "session_invalid" }, 401);
  try {
    if (tokens.accessToken && !needsRefresh(tokens.accessToken)) {
      return c.json({ ok: true });
    }
    const result = await refreshOnce(c, tokens.refreshToken);
    if (!result.ok) {
      clearSessionCookies(c);
      return c.json({ ok: false, reason: "session_invalid" }, 401);
    }
    setSessionCookies(c, result.tokens);
    return c.json({ ok: true });
  } catch (e) {
    console.error("session refresh failed", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "auth_unavailable" }, 503);
  }
});

/**
 * The signed-in profile. Protected by the normal auth chain: a signed-out caller gets 401, which
 * the client reads as "not signed in".
 */
authRoute.get("/session", async (c) => {
  const userId = c.var.userId;
  if (userId === null) return c.json({ profile: null });
  try {
    const user = await getUser(c.var.db, userId);
    return c.json({ profile: user });
  } catch (e) {
    console.error("session read failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not read profile" }, 500);
  }
});
