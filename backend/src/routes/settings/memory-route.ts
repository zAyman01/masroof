import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../auth/middleware";
import { MEMORY_TEXT_MAX } from "../../personal-memory/service";
import { MemoryPausedError } from "../../personal-memory/store";

const textBody = z.strictObject({ text: z.string().trim().min(1).max(MEMORY_TEXT_MAX) });
const enabledBody = z.strictObject({ enabled: z.boolean() });
const validId = (id: string) => z.uuid().safeParse(id).success;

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
