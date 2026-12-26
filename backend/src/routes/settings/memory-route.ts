import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../auth/middleware";
import { MEMORY_TEXT_MAX } from "../../personal-memory/service";
import { MemoryPausedError } from "../../personal-memory/store";
import { executeAgentAction } from "../../services/actions";

const textBody = z.strictObject({ text: z.string().trim().min(1).max(MEMORY_TEXT_MAX) });
const enabledBody = z.strictObject({ enabled: z.boolean() });
const validId = (id: string) => z.uuid().safeParse(id).success;
const confirmBody = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("memory_save"), text: textBody.shape.text, conversationId: z.string().regex(/^\d{1,10}$/).optional() }),
  z.strictObject({ kind: z.literal("memory_update"), memoryId: z.uuid(), oldText: textBody.shape.text, text: textBody.shape.text }),
  z.strictObject({ kind: z.literal("memory_delete"), memoryId: z.uuid(), text: textBody.shape.text }),
  z.strictObject({ kind: z.literal("memory_clear"), count: z.number().int().nonnegative(), memoryIds: z.array(z.uuid()).max(10000) }),
]);

export const memorySettingsRoute = new Hono<AppEnv>();

memorySettingsRoute.use("*", async (c, next) => {
  if (c.var.userId === null) return c.json({ error: "no profile" }, 409);
  await next();
});

memorySettingsRoute.get("/", async (c) => {
  return c.json(await c.var.db.personalMemoryStore.list(c.var.userId!));
});

memorySettingsRoute.post("/", async (c) => {
  const parsed = textBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid memory" }, 400);
  try {
    const memory = await c.var.db.transaction((tx) => tx.personalMemoryStore.create(c.var.userId!, { text: parsed.data.text, source: "settings" }));
    return c.json({ memory });
  } catch (error) {
    if (error instanceof MemoryPausedError) return c.json({ error: "personal memory is paused" }, 409);
    throw error;
  }
});

// Legacy chats are device-local. Only the preference selected by the user is sent here.
memorySettingsRoute.post("/legacy", async (c) => {
  const parsed = textBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid memory" }, 400);
  try {
    const memory = await c.var.db.transaction((tx) => tx.personalMemoryStore.create(c.var.userId!, { text: parsed.data.text, source: "legacy" }));
    return c.json({ memory });
  } catch (error) {
    if (error instanceof MemoryPausedError) return c.json({ error: "personal memory is paused" }, 409);
    throw error;
  }
});

memorySettingsRoute.post("/confirm", async (c) => {
  const parsed = confirmBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid memory action" }, 400);
  try {
    await executeAgentAction(c.var.db, c.var.userId!, parsed.data, new Date());
    return c.json({ ok: true });
  } catch (error) {
    if (error instanceof MemoryPausedError || error instanceof Error && /paused|changed|Invalid memory source/.test(error.message))
      return c.json({ error: "Memory unavailable or changed. Review again." }, 409);
    throw error;
  }
});

memorySettingsRoute.patch("/", async (c) => {
  const parsed = enabledBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid preference" }, 400);
  await c.var.db.personalMemoryStore.setEnabled(c.var.userId!, parsed.data.enabled);
  return c.json(parsed.data);
});

memorySettingsRoute.patch("/:id", async (c) => {
  const id = c.req.param("id");
  if (!validId(id)) return c.json({ error: "not found" }, 404);
  const parsed = textBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid memory" }, 400);
  const memory = await c.var.db.transaction((tx) => tx.personalMemoryStore.update(c.var.userId!, id, parsed.data.text));
  return memory ? c.json({ memory }) : c.json({ error: "not found" }, 404);
});

memorySettingsRoute.delete("/:id", async (c) => {
  const id = c.req.param("id");
  if (!validId(id) || !(await c.var.db.personalMemoryStore.delete(c.var.userId!, id))) return c.json({ error: "not found" }, 404);
  return c.body(null, 204);
});

memorySettingsRoute.delete("/", async (c) => {
  await c.var.db.personalMemoryStore.clear(c.var.userId!);
  return c.body(null, 204);
});
