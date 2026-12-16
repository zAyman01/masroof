import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app";
import { getDb, migrate, type Db } from "../../db/client";
import { REFRESH_COOKIE, SESSION_COOKIE } from "../../auth/session";
import { RECOVERY_COOKIE } from "../../auth/recovery";
import { resetAuthRateLimits } from "../../auth/rate-limit";
import type { VerifyToken } from "../../auth/verify";

const auth = {
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resend: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  verifyOtp: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  setSession: vi.fn(),
  getSession: vi.fn(),
};

vi.mock("@/auth/supabase", () => ({
  anonClient: () => ({ auth }),
  adminClient: () => ({ auth }),
  supabaseUrl: () => "https://project.supabase.co",
}));

const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const TEST_ACCESS = `${enc({ alg: "HS256" })}.${enc({ exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;

const recoveryCookie = (expiresAtMs: number) =>
  `${expiresAtMs}.${enc({ accessToken: "recovery-access", refreshToken: "recovery-refresh" })}`;

const fake: VerifyToken = async (t) => {
  if (t === TEST_ACCESS) return { authId: "user-cookie" };
  if (!t.startsWith("ok:")) throw new Error("bad token");
  return { authId: t.slice(3) };
};

const ORIGIN = "https://masroof-web.onrender.com";

let db: Db;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  vi.clearAllMocks();
  resetAuthRateLimits();
  process.env.APP_ORIGIN = ORIGIN;
  db = await getDb(":memory:");
  await migrate(db);
  app = createApp({
    getDb: async () => db,
    verify: fake,
    origins: [ORIGIN],
    refresh: async () => ({ accessToken: "fresh-access", refreshToken: "fresh-refresh" }),
  });
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });

function cookie(setCookies: string[], name: string): string | undefined {
  const raw = setCookies.find((x) => x.startsWith(`${name}=`));
  if (!raw) return undefined;
  return raw.split(";")[0]?.slice(name.length + 1);
}

describe("auth endpoints", () => {
  it("signs in and sets the session cookies", async () => {
    auth.signInWithPassword.mockResolvedValue({
      data: { session: { access_token: "access-1", refresh_token: "refresh-1" } },
      error: null,
    });
    const res = await post("/api/auth/signin", { email: "a@b.com", password: "hunter22" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const cookies = res.headers.getSetCookie();
    expect(cookie(cookies, SESSION_COOKIE)).toBe("access-1");
    expect(cookie(cookies, REFRESH_COOKIE)).toBe("refresh-1");
  });

  it("rejects a sign-in from an origin that is not allowlisted", async () => {
    const res = await post("/api/auth/signin", { email: "a@b.com", password: "hunter22" }, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("rejects a sign-in with no origin at all", async () => {
    const res = await app.request("/api/auth/signin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "a@b.com", password: "hunter22" }),
    });
    expect(res.status).toBe(403);
  });

  it("maps a rejected credential to invalid_credentials", async () => {
    auth.signInWithPassword.mockResolvedValue({ data: { session: null }, error: { status: 400, code: "invalid_credentials" } });
    const res = await post("/api/auth/signin", { email: "a@b.com", password: "wrongpass" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "invalid_credentials" });
  });

  it("rejects a malformed email before calling Supabase", async () => {
    const res = await post("/api/auth/signin", { email: "not-an-email", password: "hunter22" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "invalid_email" });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("signs up and reports that the address still needs confirming", async () => {
    auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
    const res = await post("/api/auth/signup", {
      email: "a@b.com",
      password: "hunter22",
      confirmPassword: "hunter22",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, confirmed: false });
  });

  it("never reveals that an account already exists", async () => {
    auth.signUp.mockResolvedValue({ data: {}, error: { code: "user_already_exists" } });
    const res = await post("/api/auth/signup", {
      email: "a@b.com",
      password: "hunter22",
      confirmPassword: "hunter22",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, confirmed: false });
  });

  it("rejects a mismatched password confirmation", async () => {
    const res = await post("/api/auth/signup", {
      email: "a@b.com",
      password: "hunter22",
      confirmPassword: "hunter23",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "password_mismatch" });
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it("isolates a recovery session from the rest of the API", async () => {
    auth.verifyOtp.mockResolvedValue({
      data: { session: { access_token: "recovery-access", refresh_token: "recovery-refresh" } },
      error: null,
    });
    const res = await post("/api/auth/confirm", { tokenHash: "hash", type: "recovery" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, redirectTo: "/reset-password" });
    const cookies = res.headers.getSetCookie();
    expect(cookie(cookies, RECOVERY_COOKIE)).toBeDefined();
    // The normal session is cleared so the recovery session stays isolated.
    const clearedSession = cookies.find((x) => x.startsWith(`${SESSION_COOKIE}=`));
    expect(clearedSession).toBeDefined();
    expect(clearedSession).toMatch(/Max-Age=0/i);
  });

  it("turns a signup confirmation into a session", async () => {
    auth.verifyOtp.mockResolvedValue({
      data: { session: { access_token: "access-1", refresh_token: "refresh-1" } },
      error: null,
    });
    const res = await post("/api/auth/confirm", { tokenHash: "hash", type: "signup" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, redirectTo: "/dashboard" });
    expect(cookie(res.headers.getSetCookie(), SESSION_COOKIE)).toBe("access-1");
  });

  it("rejects a confirmation link with neither a token nor a code", async () => {
    const res = await post("/api/auth/confirm", {});
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "invalid_link", isRecovery: false });
  });

  it("completes a password reset and promotes the recovery session", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { access_token: "access-2", refresh_token: "refresh-2" } } });
    auth.updateUser.mockResolvedValue({ data: { user: {} }, error: null });
    auth.signOut.mockResolvedValue({ error: null });
    const res = await post(
      "/api/auth/reset",
      { password: "newpass99", confirmPassword: "newpass99" },
      { cookie: `${RECOVERY_COOKIE}=${recoveryCookie(Date.now() + 1_800_000)}` },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, redirectTo: "/dashboard" });
    const cookies = res.headers.getSetCookie();
    expect(cookie(cookies, SESSION_COOKIE)).toBe("access-2");
    expect(cookie(cookies, RECOVERY_COOKIE)).toBe("");
  });

  it("refuses a password reset without an active recovery session", async () => {
    const res = await post("/api/auth/reset", { password: "newpass99", confirmPassword: "newpass99" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "session_expired" });
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("signs out and clears every cookie", async () => {
    auth.signOut.mockResolvedValue({ error: null });
    const res = await post("/api/auth/signout", {}, { cookie: `${SESSION_COOKIE}=access-1; ${REFRESH_COOKIE}=refresh-1` });
    expect(res.status).toBe(200);
    const cookies = res.headers.getSetCookie();
    expect(cookies.some((x) => x.startsWith(`${SESSION_COOKIE}=`) && /Max-Age=0/i.test(x))).toBe(true);
  });
});

describe("cookie-authenticated api requests", () => {
  const sessionCookie = `${SESSION_COOKIE}=${TEST_ACCESS}; ${REFRESH_COOKIE}=refresh-1`;

  it("401 without a session cookie", async () => {
    expect((await app.request("/api/dashboard")).status).toBe(401);
  });

  it("401 when the cookie request carries no origin", async () => {
    const res = await app.request("/api/dashboard", { headers: { cookie: sessionCookie } });
    expect(res.status).toBe(401);
  });

  it("401 when the cookie request carries an origin that is not allowlisted", async () => {
    const res = await app.request("/api/dashboard", {
      headers: { cookie: sessionCookie, origin: "https://evil.example" },
    });
    expect(res.status).toBe(401);
  });

  it("accepts a cookie request from an allowlisted origin", async () => {
    const res = await app.request("/api/dashboard", { headers: { cookie: sessionCookie, origin: ORIGIN } });
    expect(res.status).not.toBe(401);
  });

  it("403 while a password recovery is pending", async () => {
    const res = await app.request("/api/dashboard", {
      headers: {
        cookie: `${sessionCookie}; ${RECOVERY_COOKIE}=${recoveryCookie(Date.now() + 1_800_000)}`,
        origin: ORIGIN,
      },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "password reset required" });
  });
});
