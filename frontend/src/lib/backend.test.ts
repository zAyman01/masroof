import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
}));
// The default token getter reads Supabase cookies; tests always pass their own getter.
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

import { backendFetch, BackendError } from "./backend";

let calls: { url: string; init: RequestInit }[];

function answer(status: number, body: unknown = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    }),
  );
}

const authHeader = () => new Headers(calls[0].init.headers).get("authorization");

beforeEach(() => {
  calls = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("backendFetch", () => {
  it("sends the session token as a Bearer header", async () => {
    answer(200, { ok: true });
    await expect(backendFetch("/api/profile", undefined, async () => "t1")).resolves.toEqual({ ok: true });
    expect(authHeader()).toBe("Bearer t1");
  });

  it("sends no Authorization header without a session", async () => {
    answer(200, {});
    await backendFetch("/api/categories", undefined, async () => null);
    expect(authHeader()).toBeNull();
  });

  it("on 401 clears the session via /auth/signout (which lands on /login)", async () => {
    // Straight to /login would loop: the proxy still sees a Supabase session and bounces to /.
    answer(401, { error: "unauthorized" });
    await expect(backendFetch("/api/dashboard", undefined, async () => "expired")).rejects.toThrow(
      "REDIRECT:/auth/signout",
    );
  });

  it("keeps 409 as a BackendError (setup redirect path)", async () => {
    answer(409, { error: "no profile" });
    const err = (await backendFetch("/api/dashboard", undefined, async () => "t1").catch((e: unknown) => e)) as BackendError;
    expect(err).toBeInstanceOf(BackendError);
    expect(err.status).toBe(409);
  });

  it("turns a network failure (backend down) into a 503 BackendError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    const err = (await backendFetch("/api/dashboard", undefined, async () => "t1").catch((e: unknown) => e)) as BackendError;
    expect(err).toBeInstanceOf(BackendError);
    expect(err.status).toBe(503);
  });
});
