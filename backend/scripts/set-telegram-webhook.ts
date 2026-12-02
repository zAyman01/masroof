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
const registrationBody = (await registration.json()) as { ok?: boolean };
if (!registration.ok || registrationBody.ok === false) throw new Error("Telegram rejected webhook registration");

const info = await fetch(`${apiBase}/getWebhookInfo`);
const infoBody = (await info.json()) as { ok?: boolean; result?: { pending_update_count?: number } };
if (!info.ok || infoBody.ok === false) throw new Error("Telegram webhook registration could not be verified");
console.log(`Telegram webhook registered; pending updates: ${infoBody.result?.pending_update_count ?? 0}`);
