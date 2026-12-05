"use server";

import type { EmailOtpType } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { checkAuthRateLimit, extractClientIp } from "@/lib/auth-rate-limit";
import {
  parseRecoveryCookie,
  RECOVERY_COOKIE,
  recoveryCookieOptions,
  recoveryCookieValue,
} from "@/lib/auth-recovery";
import { validateNewPassword } from "@/lib/password";
import { safeNext } from "@/lib/safe-next";
import { appOrigin } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type AuthResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "invalid_email"
        | "invalid_password"
        | "invalid_credentials"
        | "email_not_confirmed"
        | "rate_limit"
        | "failed";
      retryAfterSec?: number;
    };

export type SignUpResult =
  | { ok: true; confirmed: boolean }
  | {
      ok: false;
      reason:
        | "invalid_email"
        | "password_too_short"
        | "password_too_long"
        | "password_mismatch"
        | "weak_password"
        | "rate_limit"
        | "failed";
      retryAfterSec?: number;
    };

export type EmailActionResult =
  | { ok: true }
  | { ok: false; reason: "invalid_email" | "rate_limit" | "failed"; retryAfterSec?: number };

export type ConfirmLinkResult =
  | { ok: true; redirectTo: string }
  | {
      ok: false;
      reason: "invalid_link" | "expired_or_used" | "pkce_mismatch" | "rate_limit" | "failed";
      isRecovery: boolean;
    };

export type CompleteResetResult =
  | { ok: true; redirectTo: string }
  | {
      ok: false;
      reason:
        | "password_too_short"
        | "password_too_long"
        | "password_mismatch"
        | "same_password"
        | "weak_password"
        | "session_expired"
        | "rate_limit"
        | "failed";
      retryAfterSec?: number;
    };

const emailSchema = z.email().max(254);
const signInPasswordSchema = z.string().min(1).max(256);
const OTP_TYPES = new Set<EmailOtpType>(["email", "magiclink", "signup", "invite", "recovery", "email_change"]);

type SupabaseAuthError = { status?: number; code?: string; message?: string };

function errorMeta(error: SupabaseAuthError | null | undefined): string {
  return `${error?.code ?? ""} ${error?.message ?? ""}`;
}

function isRateLimitError(error: SupabaseAuthError | null | undefined): boolean {
  if (!error) return false;
  return error.status === 429 || /rate.?limit/i.test(errorMeta(error));
}

function buildConfirmUrl(extra: Record<string, string> = {}): string {
  const url = new URL("/auth/confirm", appOrigin());
  for (const [k, v] of Object.entries(extra)) {
    if (v) url.searchParams.set(k, v);
  }
  return url.toString();
}

async function readIp(): Promise<string> {
  try {
    return extractClientIp(await headers());
  } catch {
    return "unknown";
  }
}

async function setRecoveryCookie(clear: boolean): Promise<void> {
  try {
    const store = await cookies();
    if (clear) {
      if (store.get(RECOVERY_COOKIE)?.value !== undefined) {
        store.set(RECOVERY_COOKIE, "", recoveryCookieOptions(true));
      }
    } else {
      store.set(RECOVERY_COOKIE, recoveryCookieValue(), recoveryCookieOptions(false));
    }
  } catch {
    // Outside request scope (e.g. direct unit test without mocked cookies).
  }
}

async function readRecoveryState(): Promise<"none" | "active" | "expired"> {
  try {
    const store = await cookies();
    return parseRecoveryCookie(store.get(RECOVERY_COOKIE)?.value);
  } catch {
    return "none";
  }
}

function normalizeNextParam(next?: string): string | undefined {
  if (!next) return undefined;
  const safe = safeNext(next);
  return safe === "/" ? undefined : safe;
}

/**
 * Email + password sign-in. Returns typed failure reasons; leaks no account existence except
 * `email_not_confirmed` (Supabase verifies the password before issuing that error).
 */
export async function signInWithPassword(email: string, password: string): Promise<AuthResult> {
  const parsedEmail = emailSchema.safeParse(String(email).trim());
  if (!parsedEmail.success) return { ok: false, reason: "invalid_email" };

  const parsedPassword = signInPasswordSchema.safeParse(String(password));
  if (!parsedPassword.success) return { ok: false, reason: "invalid_password" };

  const ip = await readIp();
  const limit = checkAuthRateLimit({ action: "sign_in", ip });
  if (!limit.allowed) return { ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsedEmail.data,
    password: parsedPassword.data,
  });
  if (!error) {
    await setRecoveryCookie(true);
    return { ok: true };
  }

  console.error("signInWithPassword failed:", error.status, error.code, error.message);
  if (isRateLimitError(error)) return { ok: false, reason: "rate_limit" };
  if (error.code === "email_not_confirmed" || /email not confirmed/i.test(error.message ?? "")) {
    return { ok: false, reason: "email_not_confirmed" };
  }
  if (error.code === "invalid_credentials" || error.status === 400) {
    return { ok: false, reason: "invalid_credentials" };
  }
  return { ok: false, reason: "failed" };
}

/**
 * Self-service email + password sign-up with strict anti-enumeration.
 */
export async function signUpWithPassword(
  email: string,
  password: string,
  confirmPassword: string,
  next?: string,
): Promise<SignUpResult> {
  const parsedEmail = emailSchema.safeParse(String(email).trim());
  if (!parsedEmail.success) return { ok: false, reason: "invalid_email" };

  const pwCheck = validateNewPassword(String(password), String(confirmPassword));
  if (pwCheck !== "ok") return { ok: false, reason: pwCheck };

  const ip = await readIp();
  const limit = checkAuthRateLimit({ action: "sign_up", email: parsedEmail.data, ip });
  if (!limit.allowed) return { ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec };

  const safeNextPath = normalizeNextParam(next);
  const emailRedirectTo = buildConfirmUrl(safeNextPath ? { next: safeNextPath } : {});

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signUp({
      email: parsedEmail.data,
      password: String(password),
      options: { emailRedirectTo },
    });

    if (!error) {
      if (data.session) {
        await setRecoveryCookie(true);
        return { ok: true, confirmed: true };
      }
      return { ok: true, confirmed: false };
    }

    console.error("signUpWithPassword failed:", error.status, error.code, error.message);
    if (error.code === "user_already_exists" || error.code === "email_exists") {
      // Anti-enumeration: match Supabase's neutral identities:[] behavior.
      return { ok: true, confirmed: false };
    }
    if (isRateLimitError(error)) return { ok: false, reason: "rate_limit" };
    if (error.code === "weak_password") return { ok: false, reason: "weak_password" };
    return { ok: false, reason: "failed" };
  } catch (e) {
    console.error("signUpWithPassword threw:", e instanceof Error ? e.name : typeof e);
    return { ok: false, reason: "failed" };
  }
}

/**
 * Resends the confirmation email with neutral anti-enumeration responses.
 */
export async function resendSignupConfirmation(email: string, next?: string): Promise<EmailActionResult> {
  const parsedEmail = emailSchema.safeParse(String(email).trim());
  if (!parsedEmail.success) return { ok: false, reason: "invalid_email" };

  const ip = await readIp();
  const limit = checkAuthRateLimit({ action: "resend", email: parsedEmail.data, ip });
  if (!limit.allowed) return { ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec };

  const safeNextPath = normalizeNextParam(next);
  const emailRedirectTo = buildConfirmUrl(safeNextPath ? { next: safeNextPath } : {});

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: parsedEmail.data,
      options: { emailRedirectTo },
    });
    if (!error) return { ok: true };

    console.error("resendSignupConfirmation failed:", error.status, error.code, error.message);
    if (isRateLimitError(error)) return { ok: false, reason: "rate_limit" };
    if ((error.status ?? 0) >= 500) return { ok: false, reason: "failed" };
    // Neutral success for non-existent or already-confirmed accounts.
    return { ok: true };
  } catch (e) {
    console.error("resendSignupConfirmation threw:", e instanceof Error ? e.name : typeof e);
    return { ok: false, reason: "failed" };
  }
}

/**
 * Sends a password recovery email with strict anti-enumeration.
 */
export async function requestPasswordReset(email: string): Promise<EmailActionResult> {
  const parsedEmail = emailSchema.safeParse(String(email).trim());
  if (!parsedEmail.success) return { ok: false, reason: "invalid_email" };

  const ip = await readIp();
  const limit = checkAuthRateLimit({ action: "reset_request", email: parsedEmail.data, ip });
  if (!limit.allowed) return { ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec };

  const redirectTo = buildConfirmUrl({ flow: "recovery" });

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.resetPasswordForEmail(parsedEmail.data, { redirectTo });
    if (!error) return { ok: true };

    console.error("requestPasswordReset failed:", error.status, error.code, error.message);
    if (isRateLimitError(error)) return { ok: false, reason: "rate_limit" };
    if ((error.status ?? 0) >= 500) return { ok: false, reason: "failed" };
    return { ok: true };
  } catch (e) {
    console.error("requestPasswordReset threw:", e instanceof Error ? e.name : typeof e);
    return { ok: false, reason: "failed" };
  }
}

/**
 * Consumes an email confirmation or password recovery token on explicit user POST action so
 * email security scanners cannot burn single-use tokens on GET prefetch.
 */
export async function confirmAuthLink(input: {
  tokenHash?: string;
  type?: string;
  code?: string;
  flow?: string;
  next?: string;
}): Promise<ConfirmLinkResult> {
  const tokenHash = input.tokenHash?.trim() ?? "";
  const rawType = input.type?.trim() ?? "";
  const code = input.code?.trim() ?? "";
  const isRecovery = rawType === "recovery" || input.flow === "recovery";

  const hasOtp = Boolean(tokenHash && rawType && OTP_TYPES.has(rawType as EmailOtpType));
  if (!hasOtp && !code) {
    return { ok: false, reason: "invalid_link", isRecovery };
  }

  const ip = await readIp();
  const limit = checkAuthRateLimit({ action: "confirm", ip });
  if (!limit.allowed) return { ok: false, reason: "rate_limit", isRecovery };

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = hasOtp
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: rawType as EmailOtpType })
      : await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      if (isRecovery) {
        await setRecoveryCookie(false);
        return { ok: true, redirectTo: "/reset-password" };
      }
      await setRecoveryCookie(true);
      const nextPath = normalizeNextParam(input.next);
      return { ok: true, redirectTo: nextPath ?? "/dashboard" };
    }

    console.error("confirmAuthLink failed:", error.status, error.code, error.message);
    if (isRateLimitError(error)) return { ok: false, reason: "rate_limit", isRecovery };
    if (!hasOtp && /code verifier|pkce/i.test(errorMeta(error))) {
      return { ok: false, reason: "pkce_mismatch", isRecovery };
    }
    if ((error.status ?? 0) >= 400 && (error.status ?? 0) < 500) {
      return { ok: false, reason: "expired_or_used", isRecovery };
    }
    return { ok: false, reason: "failed", isRecovery };
  } catch (e) {
    console.error("confirmAuthLink threw:", e instanceof Error ? e.name : typeof e);
    return { ok: false, reason: "failed", isRecovery };
  }
}

/**
 * Sets a new password during an active recovery session, revokes other sessions (best-effort),
 * and clears recovery isolation.
 */
export async function completePasswordReset(password: string, confirmPassword: string): Promise<CompleteResetResult> {
  const ip = await readIp();
  const limit = checkAuthRateLimit({ action: "reset_complete", ip });
  if (!limit.allowed) return { ok: false, reason: "rate_limit", retryAfterSec: limit.retryAfterSec };

  const recoveryState = await readRecoveryState();
  const supabase = await createSupabaseServerClient();
  if (recoveryState !== "active") {
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
    await setRecoveryCookie(true);
    return { ok: false, reason: "session_expired" };
  }

  const pwCheck = validateNewPassword(String(password), String(confirmPassword));
  if (pwCheck !== "ok") return { ok: false, reason: pwCheck };

  try {
    const { error } = await supabase.auth.updateUser({ password: String(password) });
    if (error) {
      console.error("completePasswordReset failed:", error.status, error.code, error.message);
      if (isRateLimitError(error)) return { ok: false, reason: "rate_limit" };
      if (error.code === "same_password" || /different from the old password/i.test(error.message ?? "")) {
        return { ok: false, reason: "same_password" };
      }
      if (error.code === "weak_password") return { ok: false, reason: "weak_password" };
      if (error.status === 401 || error.status === 403 || error.code === "session_not_found") {
        await supabase.auth.signOut({ scope: "local" }).catch(() => {});
        await setRecoveryCookie(true);
        return { ok: false, reason: "session_expired" };
      }
      return { ok: false, reason: "failed" };
    }

    // Best-effort revocation of other sessions; never block redirect after password already changed.
    try {
      const { error: signOutErr } = await supabase.auth.signOut({ scope: "others" });
      if (signOutErr) {
        console.error("signOut(others) failed:", signOutErr.status, signOutErr.code, signOutErr.message);
      }
    } catch (e) {
      console.error("signOut(others) threw:", e instanceof Error ? e.name : typeof e);
    }

    await setRecoveryCookie(true);
    return { ok: true, redirectTo: "/dashboard" };
  } catch (e) {
    console.error("completePasswordReset threw:", e instanceof Error ? e.name : typeof e);
    return { ok: false, reason: "failed" };
  }
}
