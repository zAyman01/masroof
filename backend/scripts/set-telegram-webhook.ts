import { BOT_COMMANDS, TelegramApi } from "../src/telegram/api";

const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
const webhookUrl = process.env.TELEGRAM_WEBHOOK_URL?.trim();
const secretToken = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();

if (!botToken || !webhookUrl || !secretToken) {
  throw new Error("TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_URL, and TELEGRAM_WEBHOOK_SECRET are required");
}
if (!webhookUrl.startsWith("https://")) throw new Error("TELEGRAM_WEBHOOK_URL must be a public HTTPS URL");

const telegram = new TelegramApi(botToken);
await telegram.setWebhook({
  url: webhookUrl,
  secretToken,
  allowedUpdates: ["message", "callback_query"],
  dropPendingUpdates: true,
});
await telegram.setMyCommands(BOT_COMMANDS);
const info = await telegram.getWebhookInfo();
console.log(
  `Telegram webhook registered: ${info.url}; pending updates: ${info.pending_update_count}${info.last_error_message ? `; last error: ${info.last_error_message}` : ""}`,
);
