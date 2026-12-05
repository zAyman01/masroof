import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { closeDb, getDb } from "./db/client";
import { startTelegramPolling } from "./telegram/polling";
import { ensureTelegramWebhook } from "./telegram/webhook";

const port = Number(process.env.PORT ?? 3001);

async function main() {
  const db = await getDb();
  const app = createApp();
  const server = serve({ fetch: app.fetch, port }, (info) => {
    console.log(`Masroof backend listening on http://localhost:${info.port}`);
  });
  if ("keepAliveTimeout" in server) server.keepAliveTimeout = 65_000;
  if ("headersTimeout" in server) server.headersTimeout = 70_000;
  if ("requestTimeout" in server) server.requestTimeout = 130_000;

  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const webhookUrl = process.env.TELEGRAM_WEBHOOK_URL?.trim();
  const pollingFlag = process.env.TELEGRAM_POLLING?.trim().toLowerCase();
  let telegramPoller: { stop: () => void } | null = null;
  if (botToken && !webhookUrl && pollingFlag !== "0" && pollingFlag !== "false") {
    telegramPoller = startTelegramPolling({ db, botToken, forceDeleteWebhook: pollingFlag === "force" });
  } else if (botToken && webhookUrl) {
    console.log(`Telegram webhook mode active (${webhookUrl}); long-polling disabled`);
    void ensureTelegramWebhook({
      botToken,
      webhookUrl,
      secretToken: process.env.TELEGRAM_WEBHOOK_SECRET?.trim(),
    }).catch((error: unknown) => {
      console.error("Telegram webhook registration failed:", error instanceof Error ? error.message : error);
    });
  }

  const shutdown = async () => {
    telegramPoller?.stop();
    server.close();
    await closeDb();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
