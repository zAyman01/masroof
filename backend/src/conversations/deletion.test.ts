import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AppEnv } from "../auth/middleware";
import { MemoryDb } from "../db/memory";
import { agentRoute } from "../routes/agent/route";
import { confirmConversationDeletion, previewConversationDeletion } from "./deletion";

describe("conversation deletion", () => {
  it("previews and deletes only exclusively sourced memories, keeping edits and other sources", async () => {
    const db = new MemoryDb();
    const a = await db.telegramStore.createConversation(1, "web", null, 1);
    const b = await db.telegramStore.createConversation(1, "telegram", "123", 1);
    await db.telegramStore.appendConversationTurn(1, "web", a.id, "hello", "hi", 1);
    const add = (text: string, ids: number[]) => db.personalMemoryStore.create(1, {
      text, source: "explicit", conversationIds: ids.map(String),
    });
    const exclusive = await add("exclusive", [a.id]);
    const multi = await add("shared", [a.id, b.id]);
    const edited = await add("before", [a.id]);
    await db.personalMemoryStore.update(1, edited.id, "after");
    const preview = (await previewConversationDeletion(db, 1, "web", a.id))!;
    expect(preview.memories.map((m) => m.id)).toEqual([exclusive.id]);
    expect(await confirmConversationDeletion(db, 1, "web", a.id, preview.token)).toEqual({ status: "deleted" });
    expect(await db.telegramStore.getConversation(1, "web", a.id)).toBeNull();
    expect(await db.telegramStore.listConversationMessages(1, "web", a.id, 10)).toEqual([]);
    expect(await db.telegramStore.getConversation(1, "telegram", b.id)).not.toBeNull();
    expect((await db.personalMemoryStore.list(1)).memories).toEqual([
      expect.objectContaining({ id: multi.id, sources: [{ conversationId: String(b.id) }] }),
      expect.objectContaining({ id: edited.id, text: "after", sources: [], source: "settings" }),
    ]);
    expect(await confirmConversationDeletion(db, 1, "web", a.id, preview.token)).toEqual({ status: "not_found" });
  });

  it("requires a fresh confirmation when the affected memories change", async () => {
    const db = new MemoryDb();
    const thread = await db.telegramStore.createConversation(1, "web", null, 1);
    const preview = (await previewConversationDeletion(db, 1, "web", thread.id))!;
    await db.personalMemoryStore.create(1, { text: "new", source: "explicit", conversationIds: [String(thread.id)] });
    const result = await confirmConversationDeletion(db, 1, "web", thread.id, preview.token);
    expect(result.status).toBe("changed");
    expect(await db.telegramStore.getConversation(1, "web", thread.id)).not.toBeNull();
    expect((await db.personalMemoryStore.list(1)).memories).toHaveLength(1);
  });

  it("requires a fresh confirmation when a message arrives in the same second", async () => {
    const db = new MemoryDb();
    const thread = await db.telegramStore.createConversation(1, "web", null, 1);
    await db.telegramStore.appendConversationTurn(1, "web", thread.id, "first", "reply", 1);
    const preview = (await previewConversationDeletion(db, 1, "web", thread.id))!;
    await db.telegramStore.appendConversationTurn(1, "web", thread.id, "second", "reply", 1);
    expect((await confirmConversationDeletion(db, 1, "web", thread.id, preview.token)).status).toBe("changed");
    expect(await db.telegramStore.getConversation(1, "web", thread.id)).not.toBeNull();
  });

  it("scopes web endpoints to the current profile and channel", async () => {
    const db = new MemoryDb();
    const thread = await db.telegramStore.createConversation(1, "web", null, 1);
    const telegram = await db.telegramStore.createConversation(1, "telegram", "123", 1);
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("db", db);
      c.set("userId", c.req.header("x-profile") === "2" ? 2 : 1);
      await next();
    });
    app.route("/agent", agentRoute);
    const path = `/agent/threads/${thread.id}`;
    expect((await app.request(`${path}/deletion-preview`, { headers: { "x-profile": "2" } })).status).toBe(404);
    expect((await app.request(`/agent/threads/${telegram.id}/deletion-preview`)).status).toBe(404);
    const preview = await (await app.request(`${path}/deletion-preview`)).json() as { token: string };
    const post = (profile: string, token: string) => app.request(`${path}/delete`, {
      method: "POST", headers: { "content-type": "application/json", "x-profile": profile }, body: JSON.stringify({ token }),
    });
    expect((await post("2", preview.token)).status).toBe(404);
    expect((await post("1", "bad")).status).toBe(400);
    expect((await post("1", "a".repeat(64))).status).toBe(409);
    expect((await post("1", preview.token)).status).toBe(200);
    expect((await app.request(path)).status).toBe(404);
  });
});
