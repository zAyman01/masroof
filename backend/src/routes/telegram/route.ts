import { createHash, randomBytes } from "node:crypto";
import { Hono } from "hono";
import { getUser } from "@/db/repo";
import type { AppEnv } from "@/auth/middleware";
import { TelegramApi } from "@/telegram/api";
import { defaultTelegramDeps } from "@/telegram/handler";
import { handleTelegramWebhook } from "@/telegram/webhook";

export const telegramRoute = new Hono<AppEnv>();

telegramRoute.post("/webhook", async (c) => {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!botToken) return c.json({ error: "telegram not configured" }, 503);
  const db = c.var.db;
  return handleTelegramWebhook(
    c.req.raw,
    {
      db,
      telegramStore: db.telegramStore,
      telegram: new TelegramApi(botToken),
      getClient: defaultTelegramDeps.getClient,
      getGuard: defaultTelegramDeps.getGuard,
      now: defaultTelegramDeps.now,
    },
    process.env.TELEGRAM_WEBHOOK_SECRET?.trim(),
  );
});

export const telegramApiRoute = new Hono<AppEnv>();

telegramApiRoute.get("/status", async (c) => {
  const userId = c.var.userId;
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const botUsername = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "") || null;
  const configured = Boolean(botToken && botUsername);
  const link = userId === null ? null : await c.var.db.telegramStore.getTelegramLinkByUserId(userId);
  return c.json({
    configured,
    botUsername,
    botUrl: botUsername ? `https://t.me/${botUsername}` : null,
    linked: Boolean(link),
    linkedAt: link?.createdAt ?? null,
  });
});

telegramApiRoute.delete("/link", async (c) => {
  const userId = c.var.userId;
  if (userId === null) return c.json({ error: "no profile" }, 409);
  const unlinked = await c.var.db.telegramStore.unlinkTelegramByUserId(userId);
  return c.json({ ok: true, unlinked });
});

telegramApiRoute.post("/link-token", async (c) => {
  const userId = c.var.userId;
  if (userId === null) return c.json({ error: "no profile" }, 409);

  const botUsername = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "");
  if (!botUsername) return c.json({ error: "telegram not configured" }, 503);

  const profile = await getUser(c.var.db, userId);
  if (!profile) return c.json({ error: "no profile" }, 409);

  const code = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(code).digest("hex");
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt = nowSec + 600;
  await c.var.db.telegramStore.createTelegramLinkToken(userId, tokenHash, expiresAt, nowSec);

  return c.json({ url: `https://t.me/${botUsername}?start=${code}`, expiresAt, botUsername });
});
