import { BOT_COMMANDS, TelegramApi } from "../src/telegram/api";

const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
const webhookUrl = process.env.TELEGRAM_WEBHOOK_URL?.trim();
const secretToken = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();

if (!botToken || !webhookUrl || !secretToken) {
  throw new Error("TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_URL, and TELEGRAM_WEBHOOK_SECRET are required");
}
if (!webhookUrl.startsWith("https://")) throw new Error("TELEGRAM_WEBHOOK_URL must be a public HTTPS URL");

const apiBase = `https://api.telegram.org/bot${botToken}`;
const registration = await fetch(`${apiBase}/setWebhook`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    url: webhookUrl,
    secret_token: secretToken,
    allowed_updates: ["message", "callback_query"],
    drop_pending_updates: true,
  }),
});
const registrationBody = (await registration.json()) as { ok?: boolean; description?: string };
if (!registration.ok || registrationBody.ok === false) {
  throw new Error(`Telegram rejected webhook registration${registrationBody.description ? `: ${registrationBody.description}` : ""}`);
}

const telegram = new TelegramApi(botToken);
await telegram.setMyCommands(BOT_COMMANDS);
const info = await telegram.getWebhookInfo();
console.log(
  `Telegram webhook registered: ${info.url}; pending updates: ${info.pending_update_count}${info.last_error_message ? `; last error: ${info.last_error_message}` : ""}`,
);
