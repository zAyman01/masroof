import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app";
import { getDb, migrate, type Db } from "../../db/client";
import { REFRESH_COOKIE, SESSION_COOKIE } from "../../auth/session";
import { RECOVERY_COOKIE } from "../../auth/recovery";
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

const recoveryCookie = (expiresAtMs: number, accessToken = "ok:recovery-user") =>
  `${expiresAtMs}.${enc({ accessToken, refreshToken: "recovery-refresh" })}`;

const fake: VerifyToken = async (t) => {
  if (t === TEST_ACCESS) return { authId: "user-cookie", email: "user@example.com" };
  if (!t.startsWith("ok:")) throw new Error("bad token");
  return { authId: t.slice(3), email: "user@example.com" };
};

const ORIGIN = "https://masroof-web.onrender.com";

let db: Db;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  vi.clearAllMocks();
  process.env.APP_ORIGIN = ORIGIN;
  // A fresh in-memory database per test also gives the rate-limit counters a fresh window.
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
    const res = await post("/api/auth/signin", { email: "a@b.com", password: "Mawja7-qmr" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const cookies = res.headers.getSetCookie();
    expect(cookie(cookies, SESSION_COOKIE)).toBe("access-1");
    expect(cookie(cookies, REFRESH_COOKIE)).toBe("refresh-1");
  });

  it("rejects a sign-in from an origin that is not allowlisted", async () => {
    const res = await post("/api/auth/signin", { email: "a@b.com", password: "Mawja7-qmr" }, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("rejects a sign-in with no origin at all", async () => {
    const res = await app.request("/api/auth/signin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "a@b.com", password: "Mawja7-qmr" }),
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
    const res = await post("/api/auth/signin", { email: "not-an-email", password: "Mawja7-qmr" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "invalid_email" });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("signs up and reports that the address still needs confirming", async () => {
    auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
    const res = await post("/api/auth/signup", {
      email: "a@b.com",
      password: "Mawja7-qmr",
      confirmPassword: "Mawja7-qmr",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, confirmed: false });
  });

  it("never reveals that an account already exists", async () => {
    auth.signUp.mockResolvedValue({ data: {}, error: { code: "user_already_exists" } });
    const res = await post("/api/auth/signup", {
      email: "a@b.com",
      password: "Mawja7-qmr",
      confirmPassword: "Mawja7-qmr",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, confirmed: false });
  });

  it("rejects a mismatched password confirmation", async () => {
    const res = await post("/api/auth/signup", {
      email: "a@b.com",
      password: "Mawja7-qmr",
      confirmPassword: "Mawja7-qmx",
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
      { password: "Nile-7kvar", confirmPassword: "Nile-7kvar" },
      { cookie: `${RECOVERY_COOKIE}=${recoveryCookie(Date.now() + 1_800_000)}` },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, redirectTo: "/dashboard" });
    const cookies = res.headers.getSetCookie();
    expect(cookie(cookies, SESSION_COOKIE)).toBe("access-2");
    expect(cookie(cookies, RECOVERY_COOKIE)).toBe("");
  });

  it("refuses a password reset without an active recovery session", async () => {
    const res = await post("/api/auth/reset", { password: "Nile-7kvar", confirmPassword: "Nile-7kvar" });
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

describe("changing the password", () => {
  const sessionCookie = `${SESSION_COOKIE}=${TEST_ACCESS}; ${REFRESH_COOKIE}=refresh-1`;
  const body = { currentPassword: "oldpass1", password: "Saqf-7mr2x", confirmPassword: "Saqf-7mr2x" };

  it("requires a session", async () => {
    const res = await post("/api/auth/password", body);
    expect(res.status).toBe(401);
  });

  it("changes the password once the current password is proven, and revokes other sessions", async () => {
    auth.signInWithPassword.mockResolvedValue({
      data: { session: { access_token: "x", refresh_token: "y" } },
      error: null,
    });
    auth.updateUser.mockResolvedValue({ error: null });
    auth.signOut.mockResolvedValue({ error: null });

    const res = await post("/api/auth/password", body, { cookie: sessionCookie });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "user@example.com", password: "oldpass1" });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "Saqf-7mr2x" });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("refuses the change when the current password is wrong", async () => {
    auth.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { status: 400, code: "invalid_credentials" },
    });
    const res = await post("/api/auth/password", body, { cookie: sessionCookie });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "invalid_credentials" });
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("rejects a new password that fails the policy before touching the account", async () => {
    const res = await post(
      "/api/auth/password",
      { ...body, password: "short", confirmPassword: "short" },
      { cookie: sessionCookie },
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "password_too_short" });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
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

  it("ignores a recovery cookie whose token the key set does not vouch for", async () => {
    // The recovery cookie is unsigned, so a page on the shared registrable domain can set one.
    // A forged token must not be able to lock the user out of their own account.
    const res = await app.request("/api/dashboard", {
      headers: {
        cookie: `${sessionCookie}; ${RECOVERY_COOKIE}=${recoveryCookie(Date.now() + 1_800_000, "forged-token")}`,
        origin: ORIGIN,
      },
    });
    expect(res.status).not.toBe(403);
  });

  it("stops gating the API once the recovery window has expired", async () => {
    const res = await app.request("/api/dashboard", {
      headers: {
        cookie: `${sessionCookie}; ${RECOVERY_COOKIE}=${recoveryCookie(Date.now() - 1_000)}`,
        origin: ORIGIN,
      },
    });
    expect(res.status).not.toBe(403);
  });
});
