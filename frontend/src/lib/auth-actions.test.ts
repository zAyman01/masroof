import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAuthRateLimits } from "./auth-rate-limit";
import { RECOVERY_COOKIE, recoveryCookieValue } from "./auth-recovery";

vi.spyOn(console, "error").mockImplementation(() => {});

const cookieJar = new Map<string, { value: string; maxAge?: number }>();
const requestHeaders = new Headers({ "x-forwarded-for": "203.0.113.5" });

vi.mock("next/headers", () => ({
  headers: async () => requestHeaders,
  cookies: async () => ({
    get: (name: string) => {
      const entry = cookieJar.get(name);
      return entry ? { name, value: entry.value } : undefined;
    },
    set: (name: string, value: string, opts?: { maxAge?: number }) => {
      cookieJar.set(name, { value, maxAge: opts?.maxAge });
    },
  }),
}));

type AuthErr = (Error & { status?: number; code?: string }) | null;

const auth = {
  signInWithPassword: vi.fn<(arg: unknown) => Promise<{ error: AuthErr }>>(async () => ({ error: null })),
  signUp: vi.fn<(arg: unknown) => Promise<{ data: { session: object | null; user: { identities?: unknown[] } | null }; error: AuthErr }>>(
    async () => ({ data: { session: null, user: { identities: [{}] } }, error: null }),
  ),
  resend: vi.fn<(arg: unknown) => Promise<{ error: AuthErr }>>(async () => ({ error: null })),
  resetPasswordForEmail: vi.fn<(email: string, opts: unknown) => Promise<{ error: AuthErr }>>(async () => ({ error: null })),
  verifyOtp: vi.fn<(arg: unknown) => Promise<{ error: AuthErr }>>(async () => ({ error: null })),
  exchangeCodeForSession: vi.fn<(code: string) => Promise<{ error: AuthErr }>>(async () => ({ error: null })),
  updateUser: vi.fn<(arg: unknown) => Promise<{ error: AuthErr }>>(async () => ({ error: null })),
  signOut: vi.fn<(opts?: { scope?: string }) => Promise<{ error: AuthErr }>>(async () => ({ error: null })),
};
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth }) }));

import {
  completePasswordReset,
  confirmAuthLink,
  requestPasswordReset,
  resendSignupConfirmation,
  signInWithPassword,
  signUpWithPassword,
} from "./auth-actions";

beforeEach(() => {
  resetAuthRateLimits();
  cookieJar.clear();
  auth.signInWithPassword.mockReset().mockResolvedValue({ error: null });
  auth.signUp.mockReset().mockResolvedValue({ data: { session: null, user: { identities: [{}] } }, error: null });
  auth.resend.mockReset().mockResolvedValue({ error: null });
  auth.resetPasswordForEmail.mockReset().mockResolvedValue({ error: null });
  auth.verifyOtp.mockReset().mockResolvedValue({ error: null });
  auth.exchangeCodeForSession.mockReset().mockResolvedValue({ error: null });
  auth.updateUser.mockReset().mockResolvedValue({ error: null });
  auth.signOut.mockReset().mockResolvedValue({ error: null });
});

describe("signInWithPassword", () => {
  it("signs in with trimmed email and password via Supabase", async () => {
    expect(await signInWithPassword(" mona@example.com ", "123456789")).toEqual({ ok: true });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: "mona@example.com",
      password: "123456789",
    });
  });

  it("rejects a malformed email without calling Supabase", async () => {
    expect(await signInWithPassword("not-an-email", "123456789")).toEqual({ ok: false, reason: "invalid_email" });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("rejects an empty password without calling Supabase", async () => {
    expect(await signInWithPassword("mona@example.com", "")).toEqual({ ok: false, reason: "invalid_password" });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "invalid credentials",
      error: Object.assign(new Error("Invalid login credentials"), { status: 400, code: "invalid_credentials" }),
      expected: "invalid_credentials",
    },
    {
      name: "email not confirmed",
      error: Object.assign(new Error("Email not confirmed"), { status: 400, code: "email_not_confirmed" }),
      expected: "email_not_confirmed",
    },
    {
      name: "rate limit",
      error: Object.assign(new Error("rate limit exceeded"), { status: 429, code: "over_request_rate_limit" }),
      expected: "rate_limit",
    },
    {
      name: "any other Supabase error",
      error: Object.assign(new Error("boom"), { status: 500 }),
      expected: "failed",
    },
  ])("maps $name to $expected", async ({ error, expected }) => {
    auth.signInWithPassword.mockResolvedValue({ error });
    expect(await signInWithPassword("mona@example.com", "123456789")).toEqual({ ok: false, reason: expected });
  });
});

describe("signUpWithPassword", () => {
  it("signs up with APP_ORIGIN/auth/confirm callback and returns confirmed:false when email confirmation is required", async () => {
    expect(await signUpWithPassword(" mona@example.com ", "secret123", "secret123", "/ask")).toEqual({
      ok: true,
      confirmed: false,
    });
    expect(auth.signUp).toHaveBeenCalledWith({
      email: "mona@example.com",
      password: "secret123",
      options: { emailRedirectTo: "http://localhost:3000/auth/confirm?next=%2Fask" },
    });
  });

  it("hides duplicate email accounts (both identities:[] and user_already_exists) to prevent enumeration", async () => {
    auth.signUp.mockResolvedValueOnce({ data: { session: null, user: { identities: [] } }, error: null });
    expect(await signUpWithPassword("existing@example.com", "secret123", "secret123")).toEqual({
      ok: true,
      confirmed: false,
    });

    resetAuthRateLimits();
    auth.signUp.mockResolvedValueOnce({
      data: { session: null, user: null },
      error: Object.assign(new Error("User already registered"), { status: 422, code: "user_already_exists" }),
    });
    expect(await signUpWithPassword("existing@example.com", "secret123", "secret123")).toEqual({
      ok: true,
      confirmed: false,
    });
  });

  it("validates password length, 72-byte UTF-8 ceiling, and mismatch locally", async () => {
    expect(await signUpWithPassword("mona@example.com", "short", "short")).toEqual({
      ok: false,
      reason: "password_too_short",
    });
    expect(await signUpWithPassword("mona@example.com", "أ".repeat(37), "أ".repeat(37))).toEqual({
      ok: false,
      reason: "password_too_long",
    });
    expect(await signUpWithPassword("mona@example.com", "secret123", "secret124")).toEqual({
      ok: false,
      reason: "password_mismatch",
    });
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it("maps weak_password and enforces 60s email cooldown", async () => {
    auth.signUp.mockResolvedValueOnce({
      data: { session: null, user: null },
      error: Object.assign(new Error("Weak password"), { status: 422, code: "weak_password" }),
    });
    expect(await signUpWithPassword("mona@example.com", "password1", "password1")).toEqual({
      ok: false,
      reason: "weak_password",
    });
    const cooled = await signUpWithPassword("mona@example.com", "password1", "password1");
    expect(cooled).toMatchObject({ ok: false, reason: "rate_limit" });
  });
});

describe("resendSignupConfirmation & requestPasswordReset", () => {
  it("returns neutral success for resend and reset requests", async () => {
    expect(await resendSignupConfirmation("mona@example.com")).toEqual({ ok: true });
    expect(auth.resend).toHaveBeenCalledWith({
      type: "signup",
      email: "mona@example.com",
      options: { emailRedirectTo: "http://localhost:3000/auth/confirm" },
    });

    expect(await requestPasswordReset("mona@example.com")).toEqual({ ok: true });
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("mona@example.com", {
      redirectTo: "http://localhost:3000/auth/confirm?flow=recovery",
    });
  });

  it("maps Supabase 429 rate limits on resend and reset", async () => {
    auth.resend.mockResolvedValueOnce({
      error: Object.assign(new Error("over limit"), { status: 429, code: "over_email_send_rate_limit" }),
    });
    expect(await resendSignupConfirmation("mona@example.com")).toEqual({ ok: false, reason: "rate_limit" });

    auth.resetPasswordForEmail.mockResolvedValueOnce({
      error: Object.assign(new Error("over limit"), { status: 429, code: "over_email_send_rate_limit" }),
    });
    expect(await requestPasswordReset("mona@example.com")).toEqual({ ok: false, reason: "rate_limit" });
  });
});

describe("confirmAuthLink", () => {
  it("verifies signup token_hash and redirects to /dashboard or safe next", async () => {
    expect(await confirmAuthLink({ tokenHash: "abc", type: "signup", next: "/ask" })).toEqual({
      ok: true,
      redirectTo: "/ask",
    });
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "abc", type: "signup" });
  });

  it("verifies recovery token_hash, sets recovery cookie, and redirects to /reset-password", async () => {
    expect(await confirmAuthLink({ tokenHash: "rec", type: "recovery" })).toEqual({
      ok: true,
      redirectTo: "/reset-password",
    });
    expect(cookieJar.get(RECOVERY_COOKIE)?.value).toMatch(/^\d+$/);
  });

  it("exchanges PKCE code and maps PKCE verifier mismatch", async () => {
    expect(await confirmAuthLink({ code: "xyz", flow: "recovery" })).toEqual({
      ok: true,
      redirectTo: "/reset-password",
    });
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith("xyz");

    auth.exchangeCodeForSession.mockResolvedValueOnce({
      error: Object.assign(new Error("both auth code and code verifier should be non-empty"), { status: 400 }),
    });
    expect(await confirmAuthLink({ code: "xyz" })).toEqual({
      ok: false,
      reason: "pkce_mismatch",
      isRecovery: false,
    });
  });

  it("rejects missing or invalid link params without calling Supabase", async () => {
    expect(await confirmAuthLink({ tokenHash: "abc", type: "nope" })).toEqual({
      ok: false,
      reason: "invalid_link",
      isRecovery: false,
    });
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });
});

describe("completePasswordReset", () => {
  it("updates password, revokes other sessions, clears recovery cookie, and redirects to /dashboard", async () => {
    cookieJar.set(RECOVERY_COOKIE, { value: recoveryCookieValue() });
    expect(await completePasswordReset("newsecret1", "newsecret1")).toEqual({
      ok: true,
      redirectTo: "/dashboard",
    });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "newsecret1" });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "others" });
    expect(cookieJar.get(RECOVERY_COOKIE)?.maxAge).toBe(0);
  });

  it("still completes and clears recovery cookie if signOut(others) fails", async () => {
    cookieJar.set(RECOVERY_COOKIE, { value: recoveryCookieValue() });
    auth.signOut.mockRejectedValueOnce(new Error("network"));
    expect(await completePasswordReset("newsecret1", "newsecret1")).toEqual({
      ok: true,
      redirectTo: "/dashboard",
    });
    expect(cookieJar.get(RECOVERY_COOKIE)?.maxAge).toBe(0);
  });

  it("maps same_password without clearing recovery cookie", async () => {
    cookieJar.set(RECOVERY_COOKIE, { value: recoveryCookieValue() });
    auth.updateUser.mockResolvedValueOnce({
      error: Object.assign(new Error("same password"), { status: 422, code: "same_password" }),
    });
    expect(await completePasswordReset("newsecret1", "newsecret1")).toEqual({
      ok: false,
      reason: "same_password",
    });
    expect(cookieJar.get(RECOVERY_COOKIE)?.maxAge).toBeUndefined();
  });

  it("fails closed when recovery cookie is missing or expired", async () => {
    expect(await completePasswordReset("newsecret1", "newsecret1")).toEqual({
      ok: false,
      reason: "session_expired",
    });
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});
