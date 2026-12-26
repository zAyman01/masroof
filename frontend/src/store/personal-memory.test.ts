import { afterEach, describe, expect, it, vi } from "vitest";
import { apiSlice } from "./api";
import { makeStore } from "./index";

afterEach(() => vi.unstubAllGlobals());

describe("personal memory settings API", () => {
  it("uses the authenticated settings endpoints for all memory operations", async () => {
    const requests: Array<{ path: string; method: string; body: unknown; credentials: RequestCredentials }> = [];
    const memory = { id: "abc", text: "Prefers tea", source: "settings", sources: [], createdAt: 1, updatedAt: 1 };
    vi.stubGlobal("fetch", vi.fn(async (request: Request) => {
      const body = request.body ? await request.clone().json() : undefined;
      requests.push({ path: new URL(request.url).pathname, method: request.method, body, credentials: request.credentials });
      if (request.method === "DELETE") return new Response(null, { status: 204 });
      const result = request.method === "GET" ? { enabled: true, memories: [memory] }
        : body && "enabled" in body ? { enabled: body.enabled } : { memory };
      return new Response(JSON.stringify(result), { headers: { "content-type": "application/json" } });
    }));
    const store = makeStore();
    const query = store.dispatch(apiSlice.endpoints.personalMemory.initiate());
    expect(await query.unwrap()).toEqual({ enabled: true, memories: [memory] });
    query.unsubscribe();
    await store.dispatch(apiSlice.endpoints.addPersonalMemory.initiate({ text: "Prefers tea" })).unwrap();
    await store.dispatch(apiSlice.endpoints.addLegacyPersonalMemory.initiate({ text: "Prefers coffee" })).unwrap();
    await store.dispatch(apiSlice.endpoints.editPersonalMemory.initiate({ id: "abc", text: "Prefers coffee" })).unwrap();
    await store.dispatch(apiSlice.endpoints.setPersonalMemoryEnabled.initiate({ enabled: false })).unwrap();
    await store.dispatch(apiSlice.endpoints.deletePersonalMemory.initiate("abc")).unwrap();
    await store.dispatch(apiSlice.endpoints.clearPersonalMemory.initiate()).unwrap();
    expect(requests.map(({ path, method, body }) => ({ path, method, body }))).toEqual([
      { path: "/api/settings/memory", method: "GET", body: undefined },
      { path: "/api/settings/memory", method: "POST", body: { text: "Prefers tea" } },
      { path: "/api/settings/memory/legacy", method: "POST", body: { text: "Prefers coffee" } },
      { path: "/api/settings/memory/abc", method: "PATCH", body: { text: "Prefers coffee" } },
      { path: "/api/settings/memory", method: "PATCH", body: { enabled: false } },
      { path: "/api/settings/memory/abc", method: "DELETE", body: undefined },
      { path: "/api/settings/memory", method: "DELETE", body: undefined },
    ]);
    expect(requests.every((request) => request.credentials === "include")).toBe(true);
  });
});
