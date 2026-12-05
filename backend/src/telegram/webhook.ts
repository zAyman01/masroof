import { timingSafeEqual } from "node:crypto";
import { BOT_COMMANDS, TelegramApi } from "./api";
import { processTelegramUpdate, type TelegramDeps } from "./handler";
import { telegramUpdateSchema } from "./update";

function secretMatches(received: string | null, expected: string | undefined): boolean {
  if (!received || !expected) return false;
  const receivedBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes);
}

export async function handleTelegramWebhook(req: Request, deps: TelegramDeps, secretToken: string | undefined): Promise<Response> {
  if (!secretMatches(req.headers.get("x-telegram-bot-api-secret-token"), secretToken)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }

  const parsed = telegramUpdateSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "invalid telegram update" }, { status: 400 });

  const claimed = await deps.telegramStore.claimTelegramUpdate(parsed.data.update_id, Math.floor(deps.now().getTime() / 1000));
  if (!claimed) return Response.json({ ok: true });

  void processTelegramUpdate(parsed.data, deps).catch((error: unknown) => {
    console.error("telegram update failed", error instanceof Error ? `${error.name}: ${error.message}` : typeof error);
  });
  return Response.json({ ok: true });
}

export async function ensureTelegramWebhook(opts: {
  botToken: string;
  webhookUrl: string;
  secretToken?: string;
  telegram?: TelegramApi;
}): Promise<void> {
  if (!opts.webhookUrl.startsWith("https://")) {
    console.warn("Telegram webhook not registered: TELEGRAM_WEBHOOK_URL must start with https://");
    return;
  }
  if (!opts.secretToken) {
    console.warn("TELEGRAM_WEBHOOK_SECRET is not set; /telegram/webhook requests will return 401");
  }
  const telegram = opts.telegram ?? new TelegramApi(opts.botToken);
  await telegram.setWebhook({
    url: opts.webhookUrl,
    secretToken: opts.secretToken,
    allowedUpdates: ["message", "callback_query"],
    dropPendingUpdates: false,
  });
  await telegram.setMyCommands(BOT_COMMANDS).catch((error: unknown) => {
    console.warn("Telegram setMyCommands skipped:", error instanceof Error ? error.message : typeof error);
  });
  const info = await telegram.getWebhookInfo().catch(() => null);
  console.log(
    `Telegram webhook active (${info?.url || opts.webhookUrl}); pending updates: ${info?.pending_update_count ?? 0}`,
  );
}
