import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "./api";

let assign: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  assign = vi.fn();
  fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
  // A protected page by default: a 401 there means the session is gone.
  vi.stubGlobal("window", { location: { assign, pathname: "/dashboard" } });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const answer = (status: number) => fetchMock.mockResolvedValue(new Response("{}", { status }));

describe("apiFetch", () => {
  it("passes the response through", async () => {
    answer(409);
    expect((await apiFetch("/api/goals")).status).toBe(409);
    expect(assign).not.toHaveBeenCalled();
  });

  it("calls the API with credentials so the session cookie travels", async () => {
    answer(200);
    await apiFetch("/api/goals");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/api/goals");
    expect(init.credentials).toBe("include");
  });

  it("refreshes once and retries when the access token expired", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const res = await apiFetch("/api/entries", { method: "POST" });
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[1]?.[0]).toContain("/api/auth/refresh");
    expect(assign).not.toHaveBeenCalled();
  });

  it("goes to /login only when refresh confirms the session is invalid", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response("{}", { status: 401 }));
    await apiFetch("/api/entries", { method: "POST" });
    expect(assign).toHaveBeenCalledWith("/login");
  });

  it("keeps the session on a temporary refresh failure", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response("{}", { status: 503 }));
    const res = await apiFetch("/api/entries", { method: "POST" });
    expect(res.status).toBe(401);
    expect(assign).not.toHaveBeenCalled();
  });

  it("leaves a 401 alone on a public page, where it only means signed out", async () => {
    // On the sign-in page a 401 is the normal answer for a visitor who is not signed in.
    // Treating it as a lost session signed the visitor out and reloaded the page, which
    // cancelled the sign-in they had just submitted.
    vi.stubGlobal("window", { location: { assign, pathname: "/login" } });
    answer(401);
    await apiFetch("/api/profile");
    expect(assign).not.toHaveBeenCalled();
  });

  it("leaves a 401 alone before the router knows the path", async () => {
    vi.stubGlobal("window", { location: { assign, pathname: "" } });
    answer(401);
    await apiFetch("/api/profile");
    expect(assign).not.toHaveBeenCalled();
  });
});
