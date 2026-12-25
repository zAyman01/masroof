import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiSlice } from "./api";
import { makeStore } from "./index";

let assign: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  assign = vi.fn();
  fetchMock = vi.fn(async () => new Response("{}", { status: 401 }));
  vi.stubGlobal("window", { location: { assign, pathname: "/dashboard" } });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

async function requestProfile(): Promise<void> {
  const store = makeStore();
  await store.dispatch(apiSlice.endpoints.profile.initiate(undefined));
}

describe("the 401 handler", () => {
  it("refreshes once and retries when the access token expired", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ profile: null }), { status: 200, headers: { "content-type": "application/json" } }));
    await requestProfile();
    const urls = fetchMock.mock.calls.map((c: unknown[]) => {
      const first = c[0] as RequestInfo | URL | { url?: string };
      if (typeof first === "string") return first;
      if (first instanceof URL) return first.toString();
      return first.url ?? "";
    });
    expect(urls.some((u: string) => u.includes("/api/auth/refresh"))).toBe(true);
    expect(assign).not.toHaveBeenCalled();
  });

  it("sends the user to /login only when refresh confirms the session is invalid", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response("{}", { status: 401 }));
    await requestProfile();
    expect(assign).toHaveBeenCalledWith("/login");
  });

  it("keeps the session on a temporary refresh failure", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response("{}", { status: 503 }));
    await requestProfile();
    expect(assign).not.toHaveBeenCalled();
  });

  it("leaves a 401 alone on a public page, where it only means signed out", async () => {
    // The sign-in page asks who the visitor is. The answer for someone who is not signed in is
    // 401, and treating that as a lost session reloaded the page - which cancelled the sign-in
    // the visitor had just submitted and left them looking at the form again.
    vi.stubGlobal("window", { location: { assign, pathname: "/login" } });
    await requestProfile();
    expect(assign).not.toHaveBeenCalled();
  });

  it("leaves a 401 alone before the router knows the path", async () => {
    vi.stubGlobal("window", { location: { assign, pathname: "" } });
    await requestProfile();
    expect(assign).not.toHaveBeenCalled();
  });
});
