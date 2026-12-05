import type { Db } from "../db/client";
import { BOT_COMMANDS, TelegramApi } from "./api";
import { defaultTelegramDeps, processTelegramUpdate, type TelegramDeps } from "./handler";
import { telegramUpdateSchema } from "./update";

const POLL_TIMEOUT_SEC = 25;
const REQUEST_TIMEOUT_MS = 35_000;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 10_000;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Starts Telegram Bot API long-polling (`getUpdates`) when running locally without a public
 * webhook URL. Deduplicates updates through `db.telegramStore.claimTelegramUpdate` just like the
 * webhook route and aborts cleanly on shutdown.
 */
export function startTelegramPolling(opts: {
  db: Db;
  botToken: string;
  forceDeleteWebhook?: boolean;
  telegram?: TelegramApi;
  deps?: Partial<Pick<TelegramDeps, "getClient" | "getGuard" | "now">>;
}): { stop: () => void } {
  const controller = new AbortController();
  const telegram = opts.telegram ?? new TelegramApi(opts.botToken);
  const deps: TelegramDeps = {
    db: opts.db,
    telegramStore: opts.db.telegramStore,
    telegram,
    getClient: opts.deps?.getClient ?? defaultTelegramDeps.getClient,
    getGuard: opts.deps?.getGuard ?? defaultTelegramDeps.getGuard,
    now: opts.deps?.now ?? defaultTelegramDeps.now,
  };

  void (async () => {
    try {
      const info = await telegram.getWebhookInfo().catch(() => null);
      if (info?.url) {
        if (opts.forceDeleteWebhook) {
          await telegram.deleteWebhook(false);
          console.log(`Cleared previous Telegram webhook (${info.url}) for local polling`);
        } else {
          console.warn(
            `Telegram webhook is currently set to ${info.url}; skipping local polling to avoid disconnecting production. Set TELEGRAM_POLLING=force to override.`,
          );
          return;
        }
      }
      const me = await telegram.getMe();
      console.log(`Telegram bot connected: @${me.username ?? me.first_name} (long-polling mode)`);
      await telegram.setMyCommands(BOT_COMMANDS).catch((error: unknown) => {
        console.warn("Telegram setMyCommands skipped:", error instanceof Error ? error.message : typeof error);
      });
    } catch (error) {
      if (!controller.signal.aborted) {
        console.warn("Telegram startup probe warning:", error instanceof Error ? error.message : typeof error);
      }
    }

    let offset: number | undefined;
    let backoffMs = BASE_BACKOFF_MS;

    while (!controller.signal.aborted) {
      try {
        const updates = await telegram.getUpdates({
          offset,
          timeout: POLL_TIMEOUT_SEC,
          allowedUpdates: ["message", "callback_query"],
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        });
        backoffMs = BASE_BACKOFF_MS;

        for (const raw of updates) {
          const parsed = telegramUpdateSchema.safeParse(raw);
          if (!parsed.success) continue;
          offset = Math.max(offset ?? 0, parsed.data.update_id + 1);
          const nowSec = Math.floor(deps.now().getTime() / 1000);
          const claimed = await deps.telegramStore.claimTelegramUpdate(parsed.data.update_id, nowSec);
          if (!claimed) continue;
          void processTelegramUpdate(parsed.data, deps).catch((error: unknown) => {
            console.error("telegram update failed", error instanceof Error ? `${error.name}: ${error.message}` : typeof error);
          });
        }
      } catch (error) {
        if (controller.signal.aborted) break;
        const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        console.warn(`Telegram polling retry in ${backoffMs}ms: ${message}`);
        await sleep(backoffMs, controller.signal);
        backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
      }
    }
  })();

  return {
    stop() {
      controller.abort();
    },
  };
}
