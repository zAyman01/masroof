import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app";
import { getDb, migrate, type Db } from "../../db/client";
import { hashPassword } from "../../auth/password";
import { jwtSecret } from "../../auth/env";
import { signAccessToken } from "../../auth/jwt";
import { RECOVERY_COOKIE, RECOVERY_TTL_MS, recoveryCookieValue } from "../../auth/recovery";
import { REFRESH_COOKIE, SESSION_COOKIE } from "../../auth/session";
import { createSession, rotateSession, sessionByRefreshToken } from "../../auth/sessions";
import { hashToken, newId } from "../../auth/tokens";
import { createUserForAuthAccount } from "../../db/repo";

type SentEmail = { to: string; subject: string; html: string; text: string };
type BreachResult = "breached" | "clear" | "unavailable";

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(async (_message: SentEmail) => {}),
  checkBreached: vi.fn(async (): Promise<BreachResult> => "clear"),
}));

vi.mock("@/auth/email/send", () => ({
  resendSender: () => mocks.sendEmail,
  EmailDeliveryError: class EmailDeliveryError extends Error {},
}));

vi.mock("@/auth/hibp", () => ({
  checkPasswordBreached: () => mocks.checkBreached(),
}));

const ORIGIN = "https://masroof-ai.com";
const PASSWORD = "Mawja7-qmr";
const NEW_PASSWORD = "Nile-7kvar";

let db: Db;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.sendEmail.mockResolvedValue(undefined);
  mocks.checkBreached.mockResolvedValue("clear");
  process.env.APP_ORIGIN = ORIGIN;
  // A fresh in-memory database per test also gives the rate-limit counters a fresh window.
  db = await getDb(":memory:");
  await migrate(db);
  app = createApp({ getDb: async () => db, origins: [ORIGIN] });
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });

const get = (path: string, headers: Record<string, string> = {}) => app.request(path, { headers });

function setCookieValue(cookies: string[], name: string): string | undefined {
  const raw = cookies.find((x) => x.startsWith(`${name}=`));
  if (!raw) return undefined;
  return raw.split(";")[0]?.slice(name.length + 1);
}

function setCookieRaw(cookies: string[], name: string): string | undefined {
  return cookies.find((x) => x.startsWith(`${name}=`));
}

/** Only live (non-deleted) cookies, ready for a `Cookie:` header. */
function activeCookies(cookies: string[]): string {
  return cookies
    .map((raw) => raw.split(";")[0] ?? "")
    .filter((pair) => {
      const value = pair.slice(pair.indexOf("=") + 1);
      return value.length > 0;
    })
    .join("; ");
}

function confirmParams(message: SentEmail): { tokenHash: string; type: string; flow?: string; next?: string } {
  const match = /(https?:\/\/[^\s]+\/auth\/confirm\?[^\s]+)/.exec(message.text);
  if (!match) throw new Error("no confirm link in the email text");
  const url = new URL(match[1]);
  return {
    tokenHash: url.searchParams.get("token_hash") ?? "",
    type: url.searchParams.get("type") ?? "",
    flow: url.searchParams.get("flow") ?? undefined,
    next: url.searchParams.get("next") ?? undefined,
  };
}

const lastEmail = (): SentEmail => {
  const call = mocks.sendEmail.mock.calls.at(-1);
  if (!call) throw new Error("no email was sent");
  return call[0];
};

async function createVerifiedAccount(email = "mona@example.com", password = PASSWORD): Promise<string> {
  const id = newId();
  const nowSec = Math.floor(Date.now() / 1000);
  await db.createAuthAccount({ id, email, passwordHash: await hashPassword(password), nowSec });
  await db.setAuthAccountEmailVerified(id, nowSec);
  return id;
}

async function signUp(email = "mona@example.com", password = PASSWORD, extra: Record<string, unknown> = {}) {
  const res = await post("/api/auth/signup", { email, password, confirmPassword: password, ...extra });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true, confirmed: false });
  return confirmParams(lastEmail());
}

async function signIn(email = "mona@example.com", password = PASSWORD) {
  const res = await post("/api/auth/signin", { email, password });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  return res.headers.getSetCookie();
}

/** Starts a recovery, returns the confirm parameters from the email and the cookie header. */
async function startRecovery(email = "mona@example.com"): Promise<{ params: ReturnType<typeof confirmParams>; cookie: string }> {
  const res = await post("/api/auth/recovery", { email });
  expect(res.status).toBe(200);
  const params = confirmParams(lastEmail());
  const confirm = await post("/api/auth/confirm", { tokenHash: params.tokenHash, type: params.type, flow: params.flow });
  expect(confirm.status).toBe(200);
  expect(await confirm.json()).toEqual({ ok: true, redirectTo: "/reset-password" });
  return { params, cookie: activeCookies(confirm.headers.getSetCookie()) };
}

describe("sign-in", () => {
  it("signs in, sets HttpOnly SameSite=Lax Secure host-only cookies with no Domain", async () => {
    await createVerifiedAccount();
    const cookies = await signIn();

    const sessionRaw = setCookieRaw(cookies, SESSION_COOKIE);
    const refreshRaw = setCookieRaw(cookies, REFRESH_COOKIE);
    expect(sessionRaw).toBeDefined();
    expect(refreshRaw).toBeDefined();
    for (const raw of [sessionRaw!, refreshRaw!]) {
      expect(raw).toMatch(/HttpOnly/i);
      expect(raw).toMatch(/Secure/i);
      expect(raw).toMatch(/SameSite=Lax/i);
      expect(raw).toMatch(/Path=\//i);
      expect(raw).not.toMatch(/Domain=/i);
    }
    expect(sessionRaw).toMatch(/Max-Age=2592000/i);
    expect(refreshRaw).toMatch(/Max-Age=2592000/i);
    expect(setCookieValue(cookies, SESSION_COOKIE)).not.toBe(setCookieValue(cookies, REFRESH_COOKIE));
  });

  it("normalizes email case and whitespace", async () => {
    await createVerifiedAccount("mona@example.com");
    const res = await post("/api/auth/signin", { email: "  MONA@Example.com ", password: PASSWORD });
    expect(res.status).toBe(200);
  });

  it("rejects a wrong password with invalid_credentials and sets no cookies", async () => {
    await createVerifiedAccount();
    const res = await post("/api/auth/signin", { email: "mona@example.com", password: "Wrong-7kvar" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "invalid_credentials" });
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("rejects an unknown email with the same invalid_credentials reason", async () => {
    const res = await post("/api/auth/signin", { email: "nobody@example.com", password: PASSWORD });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "invalid_credentials" });
  });

  it("only reveals email_not_confirmed after the correct password", async () => {
    await signUp();
    const right = await post("/api/auth/signin", { email: "mona@example.com", password: PASSWORD });
    expect(right.status).toBe(400);
    expect(await right.json()).toEqual({ ok: false, reason: "email_not_confirmed" });

    const wrong = await post("/api/auth/signin", { email: "mona@example.com", password: "Wrong-7kvar" });
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({ ok: false, reason: "invalid_credentials" });
  });

  it("rejects a malformed email before touching the account", async () => {
    const res = await post("/api/auth/signin", { email: "not-an-email", password: PASSWORD });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "invalid_email" });
  });

  it("rejects a sign-in from an origin that is not allowlisted", async () => {
    await createVerifiedAccount();
    const res = await post("/api/auth/signin", { email: "mona@example.com", password: PASSWORD }, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
  });

  it("rejects a sign-in with no origin at all", async () => {
    const res = await app.request("/api/auth/signin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "mona@example.com", password: PASSWORD }),
    });
    expect(res.status).toBe(403);
  });
});

describe("sign-up", () => {
  it("creates an unverified argon2 account and emails a branded verification link", async () => {
    const params = await signUp("Mona@Example.com", PASSWORD, { next: "/goals?x=1" });
    expect(params.type).toBe("verify_email");
    expect(params.tokenHash.length).toBeGreaterThan(20);
    expect(params.next).toBe("/goals?x=1");

    const account = await db.getAuthAccountByEmail("mona@example.com");
    expect(account).not.toBeNull();
    expect(account?.emailVerifiedAt).toBeNull();
    expect(account?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(account?.passwordHash).not.toContain(PASSWORD);

    const email = lastEmail();
    expect(email.to).toBe("mona@example.com");
    // Arabic is the default.
    expect(email.subject).toBe("أكّد بريدك الإلكتروني في مصروف");
    expect(email.text).toContain(`${ORIGIN}/auth/confirm?`);
  });

  it("sends an English email when masroof-lang=en", async () => {
    const res = await post(
      "/api/auth/signup",
      { email: "mona@example.com", password: PASSWORD, confirmPassword: PASSWORD },
      { cookie: "masroof-lang=en" },
    );
    expect(res.status).toBe(200);
    expect(lastEmail().subject).toBe("Confirm your email for Masroof");
  });

  it("drops an unsafe next target instead of putting it in the link", async () => {
    const params = await signUp("mona@example.com", PASSWORD, { next: "//evil.example/path" });
    expect(params.next).toBeUndefined();
  });

  it("rejects a mismatched confirmation", async () => {
    const res = await post("/api/auth/signup", {
      email: "mona@example.com",
      password: PASSWORD,
      confirmPassword: "Mawja7-qmx",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "password_mismatch" });
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("rejects a weak password before creating an account or sending email", async () => {
    const res = await post("/api/auth/signup", {
      email: "mona@example.com",
      password: "password123",
      confirmPassword: "password123",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "weak_password" });
    expect(await db.getAuthAccountByEmail("mona@example.com")).toBeNull();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("rejects a breached password with password_breached", async () => {
    mocks.checkBreached.mockResolvedValueOnce("breached");
    const res = await post("/api/auth/signup", {
      email: "mona@example.com",
      password: PASSWORD,
      confirmPassword: PASSWORD,
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "password_breached" });
    expect(await db.getAuthAccountByEmail("mona@example.com")).toBeNull();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("fails open (with a log) when the breach check is unavailable", async () => {
    mocks.checkBreached.mockResolvedValueOnce("unavailable");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await post("/api/auth/signup", {
        email: "mona@example.com",
        password: PASSWORD,
        confirmPassword: PASSWORD,
      });
      expect(res.status).toBe(200);
      expect(await db.getAuthAccountByEmail("mona@example.com")).not.toBeNull();
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("answers a duplicate email exactly like a fresh sign-up and sends no email", async () => {
    await createVerifiedAccount();
    const res = await post("/api/auth/signup", {
      email: "MONA@example.com",
      password: PASSWORD,
      confirmPassword: PASSWORD,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, confirmed: false });
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("reports failed when the verification email cannot be delivered", async () => {
    mocks.sendEmail.mockRejectedValueOnce(new Error("smtp down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await post("/api/auth/signup", {
        email: "mona@example.com",
        password: PASSWORD,
        confirmPassword: PASSWORD,
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ ok: false, reason: "failed" });
    } finally {
      spy.mockRestore();
    }
  });
});

describe("resend", () => {
  it("is neutral for unknown and already-verified addresses", async () => {
    const unknown = await post("/api/auth/resend", { email: "nobody@example.com" });
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toEqual({ ok: true });
    expect(mocks.sendEmail).not.toHaveBeenCalled();

    await createVerifiedAccount();
    const verified = await post("/api/auth/resend", { email: "mona@example.com" });
    expect(verified.status).toBe(200);
    expect(await verified.json()).toEqual({ ok: true });
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("sends a new link and voids the earlier unused one", async () => {
    const first = await signUp();
    const res = await post("/api/auth/resend", { email: "mona@example.com", next: "/goals" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    const second = confirmParams(lastEmail());
    expect(second.tokenHash).not.toBe(first.tokenHash);
    expect(second.next).toBe("/goals");

    const oldLink = await post("/api/auth/confirm", { tokenHash: first.tokenHash, type: first.type });
    expect(oldLink.status).toBe(400);
    expect(await oldLink.json()).toEqual({ ok: false, reason: "expired_or_used", isRecovery: false });

    const newLink = await post("/api/auth/confirm", {
      tokenHash: second.tokenHash,
      type: second.type,
      next: second.next,
    });
    expect(newLink.status).toBe(200);
    expect(await newLink.json()).toEqual({ ok: true, redirectTo: "/goals" });
  });
});

describe("email confirmation", () => {
  it("marks the account verified, starts a session and honours a safe next", async () => {
    const params = await signUp("mona@example.com", PASSWORD, { next: "/goals?x=1" });
    const res = await post("/api/auth/confirm", { tokenHash: params.tokenHash, type: params.type, next: params.next });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, redirectTo: "/goals?x=1" });
    const cookies = res.headers.getSetCookie();
    expect(setCookieValue(cookies, SESSION_COOKIE)).toBeTruthy();
    expect(setCookieValue(cookies, REFRESH_COOKIE)).toBeTruthy();
    expect((await db.getAuthAccountByEmail("mona@example.com"))?.emailVerifiedAt).not.toBeNull();
  });

  it("defaults the post-confirmation destination to /dashboard", async () => {
    const params = await signUp();
    const res = await post("/api/auth/confirm", { tokenHash: params.tokenHash, type: params.type });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, redirectTo: "/dashboard" });
  });

  it("refuses a token that was already consumed", async () => {
    const params = await signUp();
    await post("/api/auth/confirm", { tokenHash: params.tokenHash, type: params.type });
    const again = await post("/api/auth/confirm", { tokenHash: params.tokenHash, type: params.type });
    expect(again.status).toBe(400);
    expect(await again.json()).toEqual({ ok: false, reason: "expired_or_used", isRecovery: false });
  });

  it("rejects an unknown type and a missing token as invalid_link", async () => {
    const noToken = await post("/api/auth/confirm", {});
    expect(noToken.status).toBe(400);
    expect(await noToken.json()).toEqual({ ok: false, reason: "invalid_link", isRecovery: false });

    const badType = await post("/api/auth/confirm", { tokenHash: "x".repeat(43), type: "something_else" });
    expect(badType.status).toBe(400);
    expect(await badType.json()).toEqual({ ok: false, reason: "invalid_link", isRecovery: false });
  });

  it("rejects an unknown token as expired_or_used", async () => {
    const res = await post("/api/auth/confirm", { tokenHash: "x".repeat(43), type: "verify_email" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "expired_or_used", isRecovery: false });
  });
});

describe("password recovery", () => {
  it("is neutral for an unknown email", async () => {
    const res = await post("/api/auth/recovery", { email: "nobody@example.com" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("sends a recovery link and opens an isolated recovery session", async () => {
    await createVerifiedAccount();
    const { params } = await startRecovery();
    expect(params.type).toBe("recovery");
    expect(params.flow).toBe("recovery");
    expect(lastEmail().subject).toBe("إعادة تعيين كلمة السر في مصروف");
  });

  it("uses English for the recovery email when the cookie asks for it", async () => {
    await createVerifiedAccount();
    const res = await post("/api/auth/recovery", { email: "mona@example.com" }, { cookie: "masroof-lang=en" });
    expect(res.status).toBe(200);
    expect(lastEmail().subject).toBe("Reset your Masroof password");
  });

  it("isolates the recovery session: no normal session cookie, recovery cookie set, normal cookies cleared", async () => {
    await createVerifiedAccount();
    const recoveryRes = await post("/api/auth/recovery", { email: "mona@example.com" });
    expect(recoveryRes.status).toBe(200);
    const params = confirmParams(lastEmail());

    const res = await post(
      "/api/auth/confirm",
      { tokenHash: params.tokenHash, type: params.type, flow: params.flow },
      { cookie: `${SESSION_COOKIE}=stale; ${REFRESH_COOKIE}=stale` },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, redirectTo: "/reset-password" });
    const cookies = res.headers.getSetCookie();
    expect(setCookieValue(cookies, RECOVERY_COOKIE)).toBeTruthy();
    expect(setCookieValue(cookies, SESSION_COOKIE) ?? "").toBe("");
    expect(setCookieValue(cookies, REFRESH_COOKIE) ?? "").toBe("");
    expect(setCookieRaw(cookies, SESSION_COOKIE)).toMatch(/Max-Age=0/i);
  });

  it("runs the new password through the strength, breach and same-password checks", async () => {
    const accountId = await createVerifiedAccount();
    const { cookie } = await startRecovery();

    const weak = await post("/api/auth/reset", { password: "short", confirmPassword: "short" }, { cookie });
    expect(weak.status).toBe(400);
    expect(await weak.json()).toEqual({ ok: false, reason: "password_too_short" });

    const same = await post("/api/auth/reset", { password: PASSWORD, confirmPassword: PASSWORD }, { cookie });
    expect(same.status).toBe(400);
    expect(await same.json()).toEqual({ ok: false, reason: "same_password" });

    mocks.checkBreached.mockResolvedValueOnce("breached");
    const breached = await post("/api/auth/reset", { password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }, { cookie });
    expect(breached.status).toBe(400);
    expect(await breached.json()).toEqual({ ok: false, reason: "password_breached" });
    expect((await db.getAuthAccountById(accountId))?.passwordHash).toBeTruthy();

    // The failed attempts did not burn the recovery session: a valid password still works.
    const ok = await post("/api/auth/reset", { password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }, { cookie });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, redirectTo: "/dashboard" });
  });

  it("updates the password, revokes every old session and signs the user in with a fresh one", async () => {
    const accountId = await createVerifiedAccount();
    const otherSession = await createSession(db, accountId);
    const { cookie } = await startRecovery();

    const res = await post("/api/auth/reset", { password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }, { cookie });
    expect(res.status).toBe(200);
    const cookies = res.headers.getSetCookie();
    expect(setCookieValue(cookies, SESSION_COOKIE)).toBeTruthy();
    expect(setCookieValue(cookies, RECOVERY_COOKIE) ?? "").toBe("");

    // Old password no longer signs in; the new one does.
    const oldSignIn = await post("/api/auth/signin", { email: "mona@example.com", password: PASSWORD });
    expect(oldSignIn.status).toBe(400);
    expect(await oldSignIn.json()).toEqual({ ok: false, reason: "invalid_credentials" });
    await signIn("mona@example.com", NEW_PASSWORD);

    // Sessions from before the reset are revoked (including the old recovery session).
    expect(await rotateSession(db, otherSession.refreshToken)).toBeNull();
    const fresh = activeCookies(cookies);
    const profile = await get("/api/auth/session", { cookie: fresh, origin: ORIGIN });
    expect(profile.status).toBe(200);
  });

  it("refuses a reset without an active recovery session", async () => {
    await createVerifiedAccount();
    const res = await post("/api/auth/reset", { password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "session_expired" });
  });

  it("refuses a forged or expired recovery cookie", async () => {
    const accountId = await createVerifiedAccount();
    const forgedTokens = await createSession(db, "00000000-0000-4000-8000-0000000000ff");
    const forged = await post(
      "/api/auth/reset",
      { password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD },
      { cookie: `${RECOVERY_COOKIE}=${recoveryCookieValue(forgedTokens)}` },
    );
    expect(forged.status).toBe(400);
    expect(await forged.json()).toEqual({ ok: false, reason: "session_expired" });

    const tokens = await createSession(db, accountId);
    const expired = await post(
      "/api/auth/reset",
      { password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD },
      { cookie: `${RECOVERY_COOKIE}=${recoveryCookieValue(tokens, Date.now() - RECOVERY_TTL_MS - 1_000)}` },
    );
    expect(expired.status).toBe(400);
    expect(await expired.json()).toEqual({ ok: false, reason: "session_expired" });
  });

  it("accepts a recovery session whose 15-minute access token expired inside the 30-minute window", async () => {
    const accountId = await createVerifiedAccount();
    // Signed 16 minutes ago: the access token is expired, the 30-day refresh row is live.
    const expiredAccess = await createSession(db, accountId, { nowSec: Math.floor(Date.now() / 1000) - 16 * 60 });
    const cookie = `${RECOVERY_COOKIE}=${recoveryCookieValue(expiredAccess)}`;
    const res = await post("/api/auth/reset", { password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }, { cookie });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, redirectTo: "/dashboard" });
  });
});

describe("changing the password", () => {
  const body = { currentPassword: PASSWORD, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD };

  it("requires a session", async () => {
    const res = await post("/api/auth/password", body);
    expect(res.status).toBe(401);
  });

  it("requires the current password to be proven", async () => {
    await createVerifiedAccount();
    const cookies = await signIn();
    const res = await post("/api/auth/password", { ...body, currentPassword: "Wrong-7kvar" }, { cookie: activeCookies(cookies) });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: "invalid_credentials" });
  });

  it("changes the password, keeps this session and revokes the others", async () => {
    const accountId = await createVerifiedAccount();
    const otherSession = await createSession(db, accountId);
    const cookies = await signIn();
    const cookie = activeCookies(cookies);

    const res = await post("/api/auth/password", body, { cookie, origin: ORIGIN });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    // The current browser session still works; the other one is revoked.
    const current = await get("/api/auth/session", { cookie, origin: ORIGIN });
    expect(current.status).toBe(200);
    expect(await rotateSession(db, otherSession.refreshToken)).toBeNull();

    // Old password stops working; the new one signs in.
    const oldSignIn = await post("/api/auth/signin", { email: "mona@example.com", password: PASSWORD });
    expect(oldSignIn.status).toBe(400);
    await signIn("mona@example.com", NEW_PASSWORD);
  });

  it("keeps this session when the access token was refreshed in the same request", async () => {
    await createVerifiedAccount();
    const cookies = await signIn();
    const refresh = setCookieValue(cookies, REFRESH_COOKIE)!;
    const row = await db.getAuthSessionByTokenHash(hashToken(refresh));
    expect(row).not.toBeNull();
    const expiredAccess = await signAccessToken(
      { authAccountId: row!.authAccountId, sessionId: row!.id },
      { nowSec: Math.floor(Date.now() / 1000) - 1_000, secret: jwtSecret() },
    );

    const before = await post("/api/auth/password", body, {
      cookie: `${SESSION_COOKIE}=${expiredAccess}; ${REFRESH_COOKIE}=${refresh}`,
    });
    expect(before.status).toBe(200);
    expect(await before.json()).toEqual({ ok: true });
    const rotated = activeCookies(before.headers.getSetCookie());

    const after = await get("/api/auth/session", { cookie: rotated, origin: ORIGIN });
    expect(after.status).toBe(200);
  });

  it("rejects a weak, mismatched, same or breached new password without changing the hash", async () => {
    const accountId = await createVerifiedAccount();
    const cookies = await signIn();
    const cookie = activeCookies(cookies);
    const before = (await db.getAuthAccountById(accountId))?.passwordHash;

    const weak = await post("/api/auth/password", { ...body, password: "short", confirmPassword: "short" }, { cookie });
    expect(weak.status).toBe(400);
    expect(await weak.json()).toEqual({ ok: false, reason: "password_too_short" });

    const same = await post("/api/auth/password", { ...body, password: PASSWORD, confirmPassword: PASSWORD }, { cookie });
    expect(same.status).toBe(400);
    expect(await same.json()).toEqual({ ok: false, reason: "same_password" });

    mocks.checkBreached.mockResolvedValueOnce("breached");
    const breached = await post("/api/auth/password", body, { cookie });
    expect(breached.status).toBe(400);
    expect(await breached.json()).toEqual({ ok: false, reason: "password_breached" });

    expect((await db.getAuthAccountById(accountId))?.passwordHash).toBe(before);
  });
});

describe("sign-out", () => {
  it("revokes the session family and clears every cookie", async () => {
    await createVerifiedAccount();
    const cookies = await signIn();
    const cookie = activeCookies(cookies);
    const refresh = setCookieValue(cookies, REFRESH_COOKIE)!;
    const row = await db.getAuthSessionByTokenHash(hashToken(refresh));
    expect(row).not.toBeNull();

    const res = await post("/api/auth/signout", {}, { cookie });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const cleared = res.headers.getSetCookie();
    expect(cleared.some((x) => x.startsWith(`${SESSION_COOKIE}=`) && /Max-Age=0/i.test(x))).toBe(true);
    expect(cleared.some((x) => x.startsWith(`${REFRESH_COOKIE}=`) && /Max-Age=0/i.test(x))).toBe(true);
    expect(await rotateSession(db, refresh)).toBeNull();
    expect(await sessionByRefreshToken(db, refresh)).toBeNull();
  });

  it("revokes a refresh cookie even after the old access cookie expired", async () => {
    await createVerifiedAccount();
    const refresh = setCookieValue(await signIn(), REFRESH_COOKIE)!;
    const cookie = `${REFRESH_COOKIE}=${refresh}`;
    expect((await post("/api/auth/signout", {}, { cookie })).status).toBe(200);
    expect(await sessionByRefreshToken(db, refresh)).toBeNull();
  });

  it("is a quiet no-op without a session", async () => {
    const res = await post("/api/auth/signout", {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("cookie-authenticated api requests", () => {
  it("401 without a session cookie", async () => {
    expect((await app.request("/api/dashboard")).status).toBe(401);
  });

  it("401 when the cookie request carries no origin", async () => {
    await createVerifiedAccount();
    const cookies = await signIn();
    const res = await app.request("/api/dashboard", { headers: { cookie: activeCookies(cookies) } });
    expect(res.status).toBe(401);
  });

  it("401 when the cookie request carries an origin that is not allowlisted", async () => {
    await createVerifiedAccount();
    const cookies = await signIn();
    const res = await app.request("/api/dashboard", {
      headers: { cookie: activeCookies(cookies), origin: "https://evil.example" },
    });
    expect(res.status).toBe(401);
  });

  it("accepts a cookie request from an allowlisted origin", async () => {
    await createVerifiedAccount();
    const cookies = await signIn();
    const res = await get("/api/auth/session", {
      cookie: activeCookies(cookies),
      origin: ORIGIN,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profile: null });
  });

  it("renews an idle browser with only a refresh cookie once for concurrent requests", async () => {
    const accountId = await createVerifiedAccount();
    const nowSec = Math.floor(Date.now() / 1000) - 29 * 24 * 60 * 60;
    const idle = await createSession(db, accountId, { nowSec });
    const headers = { cookie: `${REFRESH_COOKIE}=${idle.refreshToken}`, origin: ORIGIN };
    const requests = await Promise.all([get("/api/auth/session", headers), get("/api/profile", headers)]);
    const cookies = requests.map((response) => response.headers.getSetCookie());
    expect(requests.map((response) => response.status)).toEqual([200, 200]);
    const successor = setCookieValue(cookies[0], REFRESH_COOKIE);
    expect(successor).toBeTruthy();
    expect(successor).not.toBe(idle.refreshToken);
    expect(setCookieValue(cookies[1], REFRESH_COOKIE)).toBe(successor);
    expect((await get("/api/profile", { ...headers, cookie: activeCookies(cookies[0]) })).status).toBe(200);
  });

  it("preserves idle cookies on a temporary refresh failure", async () => {
    await createVerifiedAccount();
    const refresh = setCookieValue(await signIn(), REFRESH_COOKIE)!;
    const headers = { cookie: `${REFRESH_COOKIE}=${refresh}`, origin: ORIGIN };
    vi.spyOn(db, "getAuthSessionByTokenHash").mockRejectedValueOnce(new Error("unavailable"));
    const unavailable = await get("/api/auth/session", headers);
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.getSetCookie()).toEqual([]);
    expect((await get("/api/auth/session", headers)).status).toBe(200);
  });

  it("rotates an expiring access token and detects refresh-token reuse", async () => {
    const accountId = await createVerifiedAccount();
    const cookies = await signIn();
    const refresh = setCookieValue(cookies, REFRESH_COOKIE)!;
    const row = await db.getAuthSessionByTokenHash(hashToken(refresh));
    expect(row).not.toBeNull();

    const nowSec = Math.floor(Date.now() / 1000);
    const expiredAccess = await signAccessToken(
      { authAccountId: accountId, sessionId: row!.id },
      { nowSec: nowSec - 1_000, secret: jwtSecret() },
    );
    const cookie = `${SESSION_COOKIE}=${expiredAccess}; ${REFRESH_COOKIE}=${refresh}`;

    const rotated = await app.request("/api/profile", { headers: { cookie, origin: ORIGIN } });
    expect(rotated.status).toBe(200);
    const rotatedCookies = rotated.headers.getSetCookie();
    const nextRefresh = setCookieValue(rotatedCookies, REFRESH_COOKIE);
    expect(nextRefresh).toBeTruthy();
    expect(nextRefresh).not.toBe(refresh);

    // Replaying the already-rotated refresh token revokes the entire family.
    const reuse = await app.request("/api/profile", { headers: { cookie, origin: ORIGIN } });
    expect(reuse.status).toBe(401);

    // The session minted moments ago is revoked too.
    const afterReuse = await app.request("/api/profile", {
      headers: { cookie: activeCookies(rotatedCookies), origin: ORIGIN },
    });
    expect(afterReuse.status).toBe(401);
  });

  it("starts a recovery-safe profile and returns the profile once one exists", async () => {
    const accountId = await createVerifiedAccount();
    const cookies = await signIn();
    const cookie = activeCookies(cookies);

    const empty = await get("/api/auth/session", { cookie, origin: ORIGIN });
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ profile: null });

    await createUserForAuthAccount(db, accountId, { name: "Mona", language: "ar", salary: 1_200_000, payDay: 25 });
    const filled = await get("/api/auth/session", { cookie, origin: ORIGIN });
    expect(filled.status).toBe(200);
    expect(await filled.json()).toMatchObject({ profile: { name: "Mona", salary: 1_200_000, payDay: 25 } });
  });

  it("403 while a password recovery is pending", async () => {
    const accountId = await createVerifiedAccount();
    const cookies = await signIn();
    const recovery = await createSession(db, accountId);
    const res = await app.request("/api/dashboard", {
      headers: {
        cookie: `${activeCookies(cookies)}; ${RECOVERY_COOKIE}=${recoveryCookieValue(recovery)}`,
        origin: ORIGIN,
      },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "password reset required" });
  });

  it("keeps the gate when the recovery access token expired but its refresh row is live", async () => {
    const accountId = await createVerifiedAccount();
    const cookies = await signIn();
    const expiredAccess = await createSession(db, accountId, { nowSec: Math.floor(Date.now() / 1000) - 16 * 60 });
    const res = await app.request("/api/dashboard", {
      headers: {
        cookie: `${activeCookies(cookies)}; ${RECOVERY_COOKIE}=${recoveryCookieValue(expiredAccess)}`,
        origin: ORIGIN,
      },
    });
    expect(res.status).toBe(403);
  });

  it("ignores a recovery cookie whose tokens are forged", async () => {
    // The recovery cookie is unsigned, so a page on the shared registrable domain can set one.
    // A forged token must not be able to lock the user out of their own account.
    await createVerifiedAccount();
    const cookies = await signIn();
    const forged = recoveryCookieValue({ accessToken: "forged", refreshToken: "forged-refresh" });
    const res = await app.request("/api/profile", {
      headers: {
        cookie: `${activeCookies(cookies)}; ${RECOVERY_COOKIE}=${forged}`,
        origin: ORIGIN,
      },
    });
    expect(res.status).not.toBe(403);
  });

  it("stops gating the API once the recovery window has expired", async () => {
    const accountId = await createVerifiedAccount();
    const cookies = await signIn();
    const recovery = await createSession(db, accountId);
    const expiredWindow = recoveryCookieValue(recovery, Date.now() - RECOVERY_TTL_MS - 1_000);
    const res = await app.request("/api/profile", {
      headers: {
        cookie: `${activeCookies(cookies)}; ${RECOVERY_COOKIE}=${expiredWindow}`,
        origin: ORIGIN,
      },
    });
    expect(res.status).not.toBe(403);
  });
});
