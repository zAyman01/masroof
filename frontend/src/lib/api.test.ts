import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "./api";

let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  assign = vi.fn();
  vi.stubGlobal("window", { location: { assign } });
});
afterEach(() => vi.unstubAllGlobals());

const answer = (status: number) => vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));

describe("apiFetch", () => {
  it("passes the response through", async () => {
    answer(409);
    expect((await apiFetch("/api/goals")).status).toBe(409);
    expect(assign).not.toHaveBeenCalled();
  });
  it("on 401 signs out and goes to /login", async () => {
    answer(401);
    await apiFetch("/api/entries", { method: "POST" });
    expect(assign).toHaveBeenCalledWith("/auth/signout");
  });
});
