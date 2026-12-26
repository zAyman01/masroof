import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AppEnv } from "../auth/middleware";
import { MemoryDb } from "../db/memory";
import { memorySettingsRoute } from "../routes/settings/memory-route";
import { MemoryPersonalMemoryStore } from "./memory-store";
import { recallPersonalMemories, saveAssistantMemory } from "./service";

function setup() {
  const db = new MemoryDb();
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", db);
    c.set("userId", c.req.header("x-profile") === "2" ? 2 : 1);
    await next();
  });
  app.route("/memory", memorySettingsRoute);
  const request = (method: string, path: string, body?: unknown, profile = "1") => app.request(`/memory${path}`, {
    method, headers: { "content-type": "application/json", "x-profile": profile },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { db, request };
}

describe("personal memory settings", () => {
  it("scopes CRUD and clearing to the active profile", async () => {
    const { request } = setup();
    const created = await request("POST", "", { text: "  Prefer concise answers  " });
    expect(created.status).toBe(200);
    const { memory } = await created.json() as { memory: { id: string; text: string; source: string } };
    expect(memory).toMatchObject({ text: "Prefer concise answers", source: "settings" });
    expect((await request("PATCH", `/${memory.id}`, { text: "forged" }, "2")).status).toBe(404);
    expect((await request("DELETE", `/${memory.id}`, undefined, "2")).status).toBe(404);
    expect(await (await request("GET", "", undefined, "2")).json()).toEqual({ enabled: true, memories: [] });
    expect((await request("PATCH", `/${memory.id}`, { text: "Updated" })).status).toBe(200);
    expect((await request("DELETE", "", undefined, "2")).status).toBe(204);
    expect((await (await request("GET", "")).json() as { memories: unknown[] }).memories).toHaveLength(1);
    expect((await request("DELETE", "")).status).toBe(204);
    expect(await (await request("GET", "")).json()).toEqual({ enabled: true, memories: [] });
  });

  it("validates text and pauses saving and recall without deleting entries", async () => {
    const { db, request } = setup();
    expect((await request("POST", "", { text: " " })).status).toBe(400);
    expect((await request("POST", "", { text: "x".repeat(501) })).status).toBe(400);
    await saveAssistantMemory(db, 1, { text: "English", source: "explicit" });
    await request("PATCH", "", { enabled: false });
    expect((await request("POST", "", { text: "Paused" })).status).toBe(409);
    const existing = (await db.personalMemoryStore.list(1)).memories[0]!;
    expect((await request("PATCH", `/${existing.id}`, { text: "English please" })).status).toBe(200);
    expect(await recallPersonalMemories(db, 1)).toEqual([]);
    expect(await saveAssistantMemory(db, 1, { text: "Do not save", source: "explicit" })).toBeNull();
    expect((await db.personalMemoryStore.list(1)).memories).toHaveLength(1);
    await request("PATCH", "", { enabled: true });
    expect(await recallPersonalMemories(db, 1)).toHaveLength(1);
  });
});

describe("memory source dependencies", () => {
  it("checks actual conversation ownership in the offline database", async () => {
    const db = new MemoryDb();
    const conversation = await db.telegramStore.createConversation(1, "web", null, 1);
    const input = { text: "Preference", source: "explicit" as const, conversationIds: [String(conversation.id)] };
    await expect(saveAssistantMemory(db, 2, input)).rejects.toThrow("Invalid memory source");
    expect(await saveAssistantMemory(db, 1, input)).toMatchObject({ sources: [{ conversationId: String(conversation.id) }] });
  });

  it("removes exclusive memories, preserves other sources and independent Settings edits", async () => {
    const store = new MemoryPersonalMemoryStore((user, id) => user === 1 && ["1", "2"].includes(id));
    await expect(store.create(2, { text: "forged", source: "explicit", conversationIds: ["1"] })).rejects.toThrow();
    const single = await store.create(1, { text: "single", source: "explicit", conversationIds: ["1"] });
    const multi = await store.create(1, { text: "multi", source: "inferred", conversationIds: ["1", "2"] });
    const edited = await store.create(1, { text: "old", source: "explicit", conversationIds: ["1"] });
    await store.update(1, edited.id, "corrected");
    expect((await store.exclusiveToConversation(1, "1")).map((m) => m.id)).toEqual([single.id]);
    await store.removeConversationSources(1, "1");
    expect((await store.list(1)).memories).toEqual([
      expect.objectContaining({ id: multi.id, sources: [{ conversationId: "2" }] }),
      expect.objectContaining({ id: edited.id, source: "settings", sources: [] }),
    ]);
  });
});
