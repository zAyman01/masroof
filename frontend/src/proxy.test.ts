import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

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

  it("sends signed-out visitors from app pages to /login", async () => {
    expect((await proxy(req("/dashboard"))).headers.get("location")).toBe("http://localhost:3000/login");
    expect((await proxy(req("/ask"))).headers.get("location")).toBe("http://localhost:3000/login");
  });

  it("lets signed-out visitors see the marketing page, login and offline page", async () => {
    for (const p of ["/", "/login", "/offline"]) expect((await proxy(req(p))).headers.get("location"), p).toBeNull();
  });

  it("sends signed-in users from / and /login to the dashboard", async () => {
    state.user = { id: "u" };
    expect((await proxy(req("/login"))).headers.get("location")).toBe("http://localhost:3000/dashboard");
    expect((await proxy(req("/"))).headers.get("location")).toBe("http://localhost:3000/dashboard");
    expect((await proxy(req("/ask"))).headers.get("location")).toBeNull();
  });

  it("keeps the session cookies httpOnly", async () => {
    await proxy(req("/dashboard"));
    expect(state.opts?.cookieOptions?.httpOnly).toBe(true);
  });
});
