import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { RECOVERY_COOKIE, recoveryCookieValue } from "@/lib/auth-recovery";

type Opts = { cookieOptions?: { httpOnly?: boolean } };
const state: { user: object | null; token: string | null; opts: Opts | null } = { user: null, token: null, opts: null };

vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, opts: Opts) => {
    state.opts = opts;
    return {
      auth: {
        getClaims: async () => ({ data: state.user ? { claims: state.user } : null }),
        getSession: async () => ({ data: { session: state.token ? { access_token: state.token } : null } }),
      },
    };
  },
}));

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
const { proxy } = await import("./proxy");

const req = (path: string, headers: Record<string, string> = {}) =>
  new NextRequest(new URL(path, "http://localhost:3000"), { headers });
const forwarded = (res: Response) => (res.headers.get("x-middleware-override-headers") ?? "").split(",");

beforeEach(() => {
  state.user = null;
  state.token = null;
  state.opts = null;
});

describe("proxy", () => {
  it("forwards /api with the session token and without browser cookies or Authorization", async () => {
    state.user = { id: "u" };
    state.token = "tok";
    const res = await proxy(req("/api/dashboard?today=2026-11-29", { cookie: "sb-x=secret", authorization: "Bearer forged" }));
    expect(res.headers.get("x-middleware-rewrite")).toBe("http://127.0.0.1:3001/api/dashboard?today=2026-11-29");
    expect(res.headers.get("x-middleware-request-authorization")).toBe("Bearer tok");
    expect(forwarded(res)).not.toContain("cookie");
  });

  it("forwards /api without a token when signed out (backend answers 401)", async () => {
    const res = await proxy(req("/api/dashboard", { authorization: "Bearer forged" }));
    expect(forwarded(res)).not.toContain("authorization");
  });

  it("sends signed-out visitors from app pages to /login and from /reset-password to /forgot-password?expired=1", async () => {
    expect((await proxy(req("/dashboard"))).headers.get("location")).toBe("http://localhost:3000/login");
    expect((await proxy(req("/ask"))).headers.get("location")).toBe("http://localhost:3000/login");
    expect((await proxy(req("/reset-password"))).headers.get("location")).toBe("http://localhost:3000/forgot-password?expired=1");
  });

  it("lets signed-out visitors see marketing, login, signup, forgot-password, confirm, and offline", async () => {
    for (const p of ["/", "/login", "/signup", "/forgot-password", "/auth/confirm", "/offline"]) {
      expect((await proxy(req(p))).headers.get("location"), p).toBeNull();
    }
  });

  it("redirects root auth email params to /auth/confirm", async () => {
    expect((await proxy(req("/?token_hash=abc&type=recovery"))).headers.get("location")).toBe(
      "http://localhost:3000/auth/confirm?token_hash=abc&type=recovery",
    );
    expect((await proxy(req("/?code=xyz"))).headers.get("location")).toBe("http://localhost:3000/auth/confirm?code=xyz");
  });

  it("sends normally signed-in users from auth entry routes to /dashboard while allowing / and app pages", async () => {
    state.user = { id: "u" };
    for (const p of ["/login", "/signup", "/forgot-password", "/reset-password"]) {
      expect((await proxy(req(p))).headers.get("location"), p).toBe("http://localhost:3000/dashboard");
    }
    expect((await proxy(req("/"))).headers.get("location")).toBeNull();
    expect((await proxy(req("/ask"))).headers.get("location")).toBeNull();
  });

  it("isolates active recovery sessions to /reset-password and blocks /api/* with 403", async () => {
    state.user = { id: "u" };
    state.token = "tok";
    const activeCookie = `${RECOVERY_COOKIE}=${recoveryCookieValue()}`;

    const apiRes = await proxy(req("/api/dashboard", { cookie: activeCookie }));
    expect(apiRes.status).toBe(403);

    expect((await proxy(req("/dashboard", { cookie: activeCookie }))).headers.get("location")).toBe(
      "http://localhost:3000/reset-password",
    );
    expect((await proxy(req("/", { cookie: activeCookie }))).headers.get("location")).toBe(
      "http://localhost:3000/reset-password",
    );
    for (const allowed of ["/reset-password", "/auth/signout", "/lang"]) {
      expect((await proxy(req(allowed, { cookie: activeCookie }))).headers.get("location"), allowed).toBeNull();
    }
  });

  it("fails closed to /auth/signout when the recovery cookie is expired", async () => {
    state.user = { id: "u" };
    const expiredCookie = `${RECOVERY_COOKIE}=${Date.now() - 10_000}`;

    expect((await proxy(req("/dashboard", { cookie: expiredCookie }))).headers.get("location")).toBe(
      "http://localhost:3000/auth/signout",
    );
    expect((await proxy(req("/reset-password", { cookie: expiredCookie }))).headers.get("location")).toBe(
      "http://localhost:3000/auth/signout",
    );
    expect((await proxy(req("/auth/signout", { cookie: expiredCookie }))).headers.get("location")).toBeNull();
  });

  it("keeps the session cookies httpOnly", async () => {
    await proxy(req("/dashboard"));
    expect(state.opts?.cookieOptions?.httpOnly).toBe(true);
  });
});
