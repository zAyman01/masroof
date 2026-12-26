import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { defaultDeps, handleAgent } from "./handler";
import { confirmConversationDeletion, previewConversationDeletion } from "../../conversations/deletion";

export const agentRoute = new Hono<AppEnv>();
agentRoute.post("/", (c) => handleAgent(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));

agentRoute.post("/threads", async (c) => {
  if (c.var.userId === null) return c.json({ error: "no profile" }, 409);
  const thread = await c.var.db.telegramStore.createConversation(c.var.userId, "web", null, Math.floor(Date.now() / 1000));
  return c.json(thread, 201);
});

agentRoute.get("/threads", async (c) => {
  if (c.var.userId === null) return c.json({ error: "no profile" }, 409);
  return c.json({ threads: await c.var.db.telegramStore.listConversations(c.var.userId, "web") });
});

agentRoute.get("/threads/:id", async (c) => {
  if (c.var.userId === null) return c.json({ error: "no profile" }, 409);
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id < 1) return c.json({ error: "conversation not found" }, 404);
  const store = c.var.db.telegramStore;
  const thread = await store.getConversation(c.var.userId, "web", id);
  if (!thread) return c.json({ error: "conversation not found" }, 404);
  return c.json({ id, messages: await store.listConversationMessages(c.var.userId, "web", id, 2000) });
});

agentRoute.get("/threads/:id/deletion-preview", async (c) => {
  if (c.var.userId === null) return c.json({ error: "no profile" }, 409);
  const preview = await previewConversationDeletion(c.var.db, c.var.userId, "web", Number(c.req.param("id")));
  return preview ? c.json(preview) : c.json({ error: "conversation not found" }, 404);
});

agentRoute.post("/threads/:id/delete", async (c) => {
  if (c.var.userId === null) return c.json({ error: "no profile" }, 409);
  const body = await c.req.json().catch(() => null) as { token?: unknown } | null;
  if (!body || typeof body.token !== "string" || !/^[a-f0-9]{64}$/.test(body.token)) return c.json({ error: "invalid confirmation" }, 400);
  const result = await confirmConversationDeletion(c.var.db, c.var.userId, "web", Number(c.req.param("id")), body.token);
  if (result.status === "not_found") return c.json({ error: "conversation not found" }, 404);
  return result.status === "changed" ? c.json(result, 409) : c.json(result);
});
