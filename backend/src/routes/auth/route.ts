import { Hono } from "hono";
import type { Context, Next } from "hono";
import { getCookie } from "hono/cookie";
import { z } from "zod";
import type { AppEnv } from "../../auth/middleware";
import { isAllowedOrigin } from "../../auth/origins";
import { validateNewPassword } from "../../auth/password";
import { clearRecoveryCookie, readRecoveryState, readRecoveryTokens, setRecoveryCookie } from "../../auth/recovery";
import { safeNext } from "../../auth/safe-next";
import { checkAuthRateLimit, extractClientIp } from "../../auth/rate-limit";
import { clearSessionCookies, readSessionTokens, setSessionCookies, type SessionTokens } from "../../auth/session";
import { anonClient } from "../../auth/supabase";
import { isProduction } from "../../auth/env";
import { getUser } from "../../db/repo";

export const authRoute = new Hono<AppEnv>();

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

function sessionTokens(session: { access_token: string; refresh_token: string } | null): SessionTokens | null {
  if (!session?.access_token || !session.refresh_token) return null;
  return { accessToken: session.access_token, refreshToken: session.refresh_token };
}

function clientIp(c: { req: { header(name: string): string | undefined } }): string {
  return extractClientIp({ get: (name: string) => c.req.header(name) ?? null });
}

type SupabaseAuthError = { status?: number; code?: string; message?: string };
function errorMeta(error: SupabaseAuthError | null | undefined): string {
  return `${error?.code ?? ""} ${error?.message ?? ""}`;
}
function isRateLimitError(error: SupabaseAuthError | null | undefined): boolean {
  if (!error) return false;
  return error.status === 429 || /rate.?limit/i.test(errorMeta(error));
}

const emailSchema = z.email().max(254);
const signInPasswordSchema = z.string().min(1).max(256);
const OTP_TYPES = new Set(["email", "magiclink", "signup", "invite", "recovery", "email_change"]);

const signInBody = z.object({ email: z.string(), password: z.string() });
const signUpBody = z.object({ email: z.string(), password: z.string(), confirmPassword: z.string(), next: z.string().optional() });
const emailBody = z.object({ email: z.string(), next: z.string().optional() });
const confirmBody = z.object({
  tokenHash: z.string().optional(),
  type: z.string().optional(),
  code: z.string().optional(),
  flow: z.string().optional(),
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

/**
 * Email + password sign-in. Returns typed failure reasons; leaks no account existence except
 * `email_not_confirmed` (Supabase verifies the password before issuing that error).
 */
authRoute.post("/signin", async (c) => {
  const parsed = signInBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ ok: false, reason: "invalid_request" }, 400);

  const email = emailSchema.safeParse(parsed.data.email.trim());
  if (!email.success) return c.json({ ok: false, reason: "invalid_email" }, 400);
  const password = signInPasswordSchema.safeParse(parsed.data.password);
  if (!password.success) return c.json({ ok: false, reason: "invalid_password" }, 400);

  const limit = await checkAuthRateLimit(c.var.db, { action: "sign_in", email: email.data, ip: clientIp(c) });
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSec));
    return c.json({ ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec }, 429);
  }

  const { data, error } = await anonClient().auth.signInWithPassword({ email: email.data, password: password.data });
  if (error) {
    console.error("signin failed:", error.status, error.code, error.message);
    if (isRateLimitError(error)) return c.json({ ok: false, reason: "rate_limit" }, 429);
    if (error.code === "email_not_confirmed" || /email not confirmed/i.test(error.message ?? "")) {
      return c.json({ ok: false, reason: "email_not_confirmed" }, 400);
    }
    if (error.code === "invalid_credentials" || error.status === 400) {
      return c.json({ ok: false, reason: "invalid_credentials" }, 400);
    }
    return c.json({ ok: false, reason: "failed" }, 400);
  }

  const tokens = sessionTokens(data.session);
  if (!tokens) return c.json({ ok: false, reason: "failed" }, 400);
  setSessionCookies(c, tokens);
  clearRecoveryCookie(c);
  return c.json({ ok: true });
});

/** Self-service email + password sign-up with strict anti-enumeration. */
authRoute.post("/signup", async (c) => {
  const parsed = signUpBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ ok: false, reason: "invalid_request" }, 400);

  const email = emailSchema.safeParse(parsed.data.email.trim());
  if (!email.success) return c.json({ ok: false, reason: "invalid_email" }, 400);

  const pwCheck = validateNewPassword(parsed.data.password, parsed.data.confirmPassword);
  if (pwCheck !== "ok") return c.json({ ok: false, reason: pwCheck }, 400);

  const limit = await checkAuthRateLimit(c.var.db, { action: "sign_up", email: email.data, ip: clientIp(c) });
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSec));
    return c.json({ ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec }, 429);
  }

  const safeNextPath = normalizeNextParam(parsed.data.next);
  const emailRedirectTo = buildConfirmUrl(safeNextPath ? { next: safeNextPath } : {});

  try {
    const { data, error } = await anonClient().auth.signUp({
      email: email.data,
      password: parsed.data.password,
      options: { emailRedirectTo },
    });

    if (!error) {
      if (data.session) {
        setSessionCookies(c, sessionTokens(data.session)!);
        clearRecoveryCookie(c);
        return c.json({ ok: true, confirmed: true });
      }
      return c.json({ ok: true, confirmed: false });
    }

    console.error("signup failed:", error.status, error.code, error.message);
    if (error.code === "user_already_exists" || error.code === "email_exists") {
      // Anti-enumeration: match Supabase's neutral identities:[] behavior.
      return c.json({ ok: true, confirmed: false });
    }
    if (isRateLimitError(error)) return c.json({ ok: false, reason: "rate_limit" }, 429);
    if (error.code === "weak_password") return c.json({ ok: false, reason: "weak_password" }, 400);
    return c.json({ ok: false, reason: "failed" }, 400);
  } catch (e) {
    console.error("signup threw:", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "failed" }, 400);
  }
});

/** Resends the confirmation email with neutral anti-enumeration responses. */
authRoute.post("/resend", async (c) => {
  const parsed = emailBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ ok: false, reason: "invalid_request" }, 400);

  const email = emailSchema.safeParse(parsed.data.email.trim());
  if (!email.success) return c.json({ ok: false, reason: "invalid_email" }, 400);

  const limit = await checkAuthRateLimit(c.var.db, { action: "resend", email: email.data, ip: clientIp(c) });
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSec));
    return c.json({ ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec }, 429);
  }

  const safeNextPath = normalizeNextParam(parsed.data.next);
  const emailRedirectTo = buildConfirmUrl(safeNextPath ? { next: safeNextPath } : {});

  try {
    const { error } = await anonClient().auth.resend({ type: "signup", email: email.data, options: { emailRedirectTo } });
    if (!error) return c.json({ ok: true });
    console.error("resend failed:", error.status, error.code, error.message);
    if (isRateLimitError(error)) return c.json({ ok: false, reason: "rate_limit" }, 429);
    if ((error.status ?? 0) >= 500) return c.json({ ok: false, reason: "failed" }, 400);
    return c.json({ ok: true });
  } catch (e) {
    console.error("resend threw:", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "failed" }, 400);
  }
});

/** Sends a password recovery email with strict anti-enumeration. */
authRoute.post("/recovery", async (c) => {
  const parsed = emailBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ ok: false, reason: "invalid_request" }, 400);

  const email = emailSchema.safeParse(parsed.data.email.trim());
  if (!email.success) return c.json({ ok: false, reason: "invalid_email" }, 400);

  const limit = await checkAuthRateLimit(c.var.db, { action: "reset_request", email: email.data, ip: clientIp(c) });
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSec));
    return c.json({ ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec }, 429);
  }

  const redirectTo = buildConfirmUrl({ flow: "recovery" });

  try {
    const { error } = await anonClient().auth.resetPasswordForEmail(email.data, { redirectTo });
    if (!error) return c.json({ ok: true });
    console.error("recovery failed:", error.status, error.code, error.message);
    if (isRateLimitError(error)) return c.json({ ok: false, reason: "rate_limit" }, 429);
    if ((error.status ?? 0) >= 500) return c.json({ ok: false, reason: "failed" }, 400);
    return c.json({ ok: true });
  } catch (e) {
    console.error("recovery threw:", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "failed" }, 400);
  }
});

/**
 * Consumes an email confirmation or password recovery token on explicit user POST action so
 * email security scanners cannot burn single-use tokens on GET prefetch.
 */
authRoute.post("/confirm", async (c) => {
  const parsed = confirmBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ ok: false, reason: "invalid_link", isRecovery: false }, 400);

  const tokenHash = parsed.data.tokenHash?.trim() ?? "";
  const rawType = parsed.data.type?.trim() ?? "";
  const code = parsed.data.code?.trim() ?? "";
  const isRecovery = rawType === "recovery" || parsed.data.flow === "recovery";

  const hasOtp = Boolean(tokenHash && rawType && OTP_TYPES.has(rawType));
  if (!hasOtp && !code) return c.json({ ok: false, reason: "invalid_link", isRecovery }, 400);

  const limit = await checkAuthRateLimit(c.var.db, { action: "confirm", ip: clientIp(c) });
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSec));
    return c.json({ ok: false, reason: "rate_limit", isRecovery, retryAfterSec: limit.retryAfterSec }, 429);
  }

  try {
    const client = anonClient();
    const { data, error } = hasOtp
      ? await client.auth.verifyOtp({ token_hash: tokenHash, type: rawType as never })
      : await client.auth.exchangeCodeForSession(code);

    if (!error) {
      const tokens = sessionTokens(data.session);
      if (!tokens) return c.json({ ok: false, reason: "failed", isRecovery }, 400);
      if (isRecovery) {
        // The recovery session is isolated from the rest of the API until a new password is saved.
        clearSessionCookies(c);
        setRecoveryCookie(c, tokens);
        return c.json({ ok: true, redirectTo: "/reset-password" });
      }
      clearRecoveryCookie(c);
      setSessionCookies(c, tokens);
      return c.json({ ok: true, redirectTo: normalizeNextParam(parsed.data.next) ?? "/dashboard" });
    }

    console.error("confirm failed:", error.status, error.code, error.message);
    if (isRateLimitError(error)) return c.json({ ok: false, reason: "rate_limit", isRecovery }, 429);
    if (!hasOtp && /code verifier|pkce/i.test(errorMeta(error))) {
      return c.json({ ok: false, reason: "pkce_mismatch", isRecovery }, 400);
    }
    if ((error.status ?? 0) >= 400 && (error.status ?? 0) < 500) {
      return c.json({ ok: false, reason: "expired_or_used", isRecovery }, 400);
    }
    return c.json({ ok: false, reason: "failed", isRecovery }, 400);
  } catch (e) {
    console.error("confirm threw:", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "failed", isRecovery }, 400);
  }
});

/**
 * Sets a new password during an active recovery session, revokes other sessions (best-effort),
 * and clears recovery isolation.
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
  const recoveryTokens = readRecoveryTokens(getCookie(c, "masroof-recovery"));
  if (recoveryState !== "active" || !recoveryTokens) {
    clearSessionCookies(c);
    clearRecoveryCookie(c);
    return c.json({ ok: false, reason: "session_expired" }, 400);
  }

  const pwCheck = validateNewPassword(parsed.data.password, parsed.data.confirmPassword);
  if (pwCheck !== "ok") return c.json({ ok: false, reason: pwCheck }, 400);

  try {
    const client = anonClient();
    await client.auth.setSession({ access_token: recoveryTokens.accessToken, refresh_token: recoveryTokens.refreshToken });

    const { error } = await client.auth.updateUser({ password: parsed.data.password });
    if (error) {
      console.error("reset failed:", error.status, error.code, error.message);
      if (isRateLimitError(error)) return c.json({ ok: false, reason: "rate_limit" }, 429);
      if (error.code === "same_password" || /different from the old password/i.test(error.message ?? "")) {
        return c.json({ ok: false, reason: "same_password" }, 400);
      }
      if (error.code === "weak_password") return c.json({ ok: false, reason: "weak_password" }, 400);
      if (error.status === 401 || error.status === 403 || error.code === "session_not_found") {
        clearSessionCookies(c);
        clearRecoveryCookie(c);
        return c.json({ ok: false, reason: "session_expired" }, 400);
      }
      return c.json({ ok: false, reason: "failed" }, 400);
    }

    // Best-effort revocation of other sessions; never block the redirect after the password changed.
    try {
      const { error: signOutErr } = await client.auth.signOut({ scope: "others" });
      if (signOutErr) console.error("signOut(others) failed:", signOutErr.status, signOutErr.code, signOutErr.message);
    } catch (e) {
      console.error("signOut(others) threw:", e instanceof Error ? e.name : typeof e);
    }

    // The recovery session is a full session, so it becomes the session once the password is saved.
    const tokens = sessionTokens((await client.auth.getSession()).data.session) ?? recoveryTokens;
    setSessionCookies(c, tokens);
    clearRecoveryCookie(c);
    return c.json({ ok: true, redirectTo: "/dashboard" });
  } catch (e) {
    console.error("reset threw:", e instanceof Error ? e.name : typeof e);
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

  const authEmail = c.var.authEmail;
  if (!authEmail) return c.json({ ok: false, reason: "failed" }, 400);

  const limit = await checkAuthRateLimit(c.var.db, {
    action: "change_password",
    email: authEmail,
    ip: clientIp(c),
  });
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSec));
    return c.json({ ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec }, 429);
  }

  const pwCheck = validateNewPassword(parsed.data.password, parsed.data.confirmPassword);
  if (pwCheck !== "ok") return c.json({ ok: false, reason: pwCheck }, 400);

  try {
    // Re-authenticate with the current password before changing it. Supabase accepts a password
    // change from any valid session, so without this step a stolen cookie would be enough.
    const { error: signInError } = await anonClient().auth.signInWithPassword({
      email: authEmail,
      password: parsed.data.currentPassword,
    });
    if (signInError) {
      if (isRateLimitError(signInError)) return c.json({ ok: false, reason: "rate_limit" }, 429);
      return c.json({ ok: false, reason: "invalid_credentials" }, 400);
    }

    const client = anonClient();
    const tokens = readSessionTokens(c);
    if (tokens) {
      await client.auth.setSession({ access_token: tokens.accessToken, refresh_token: tokens.refreshToken });
    }

    const { error } = await client.auth.updateUser({ password: parsed.data.password });
    if (error) {
      console.error("password change failed:", error.status, error.code, error.message);
      if (isRateLimitError(error)) return c.json({ ok: false, reason: "rate_limit" }, 429);
      if (error.code === "same_password" || /different from the old password/i.test(error.message ?? "")) {
        return c.json({ ok: false, reason: "same_password" }, 400);
      }
      if (error.code === "weak_password") return c.json({ ok: false, reason: "weak_password" }, 400);
      return c.json({ ok: false, reason: "failed" }, 400);
    }

    // The password changed: revoke every other session.
    try {
      const { error: signOutErr } = await client.auth.signOut({ scope: "others" });
      if (signOutErr) console.error("signOut(others) failed:", signOutErr.status, signOutErr.code, signOutErr.message);
    } catch (e) {
      console.error("signOut(others) threw:", e instanceof Error ? e.name : typeof e);
    }

    return c.json({ ok: true });
  } catch (e) {
    console.error("password change threw:", e instanceof Error ? e.name : typeof e);
    return c.json({ ok: false, reason: "failed" }, 400);
  }
});

/** Signs out: revokes the Supabase session when one is present, then clears every cookie. */
authRoute.post("/signout", async (c) => {
  const tokens = readSessionTokens(c);
  if (tokens) {
    try {
      const client = anonClient();
      await client.auth.setSession({ access_token: tokens.accessToken, refresh_token: tokens.refreshToken });
      await client.auth.signOut({ scope: "local" });
    } catch (e) {
      console.error("signout threw:", e instanceof Error ? e.name : typeof e);
    }
  }
  clearSessionCookies(c);
  clearRecoveryCookie(c);
  return c.json({ ok: true });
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

/**
 * Cookie-authenticated requests must come from an allowed browser origin. A stolen cookie
 * replayed by a script carries no Origin header and is rejected; Bearer-authenticated callers
 * (Telegram, native clients) are unaffected.
 */
export function cookieRequestAllowed(c: { req: { header(name: string): string | undefined } }): boolean {
  return isAllowedOrigin(c.req.header("origin"));
}
