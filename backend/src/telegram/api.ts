export type TelegramInlineButton = { text: string; callback_data?: string; url?: string };
export type TelegramInlineKeyboard = { inline_keyboard: TelegramInlineButton[][] };

export type TelegramFile = { fileId: string; filePath: string; fileSize?: number };
export type TelegramBotCommand = { command: string; description: string };
export type TelegramBotUser = { id: number; username?: string; first_name: string };
export type TelegramWebhookInfo = { url: string; pending_update_count: number; last_error_message?: string };
export type TelegramChatAction = "typing" | "upload_photo" | "record_voice";

export const BOT_COMMANDS: readonly TelegramBotCommand[] = [
  { command: "start", description: "Link your Masroof account / ربط حساب مصروف" },
  { command: "new", description: "Start a fresh conversation / بدء محادثة جديدة" },
  { command: "conversations", description: "Review and delete conversations / مراجعة وحذف المحادثات" },
  { command: "help", description: "Show commands & tips / عرض الأوامر" },
  { command: "settings", description: "Open Masroof settings / فتح الإعدادات" },
  { command: "cancel", description: "Cancel pending draft / إلغاء المسودة الحالية" },
  { command: "unlink", description: "Unlink this Telegram chat / فصل ربط تيليجرام" },
];

const TELEGRAM_MESSAGE_LIMIT = 4096;

export function splitTelegramText(text: string): string[] {
  const characters = Array.from(text);
  if (characters.length === 0) return [];
  const chunks: string[] = [];
  for (let index = 0; index < characters.length; index += TELEGRAM_MESSAGE_LIMIT) {
    chunks.push(characters.slice(index, index + TELEGRAM_MESSAGE_LIMIT).join(""));
  }
  return chunks;
}

export class TelegramApi {
  constructor(
    private readonly botToken: string,
    private readonly baseUrl = "https://api.telegram.org",
  ) {}

  async getMe(): Promise<TelegramBotUser> {
    const payload = await this.request<{ ok?: boolean; result?: TelegramBotUser }>("getMe");
    if (!payload.result) throw new Error("telegram getMe returned empty result");
    return payload.result;
  }

  async getWebhookInfo(): Promise<TelegramWebhookInfo> {
    const payload = await this.request<{ ok?: boolean; result?: TelegramWebhookInfo }>("getWebhookInfo");
    return {
      url: payload.result?.url ?? "",
      pending_update_count: payload.result?.pending_update_count ?? 0,
      last_error_message: payload.result?.last_error_message,
    };
  }

  async deleteWebhook(dropPendingUpdates = false): Promise<void> {
    await this.request("deleteWebhook", { drop_pending_updates: dropPendingUpdates });
  }

  async setWebhook(opts: {
    url: string;
    secretToken?: string;
    allowedUpdates?: string[];
    dropPendingUpdates?: boolean;
  }): Promise<void> {
    await this.request("setWebhook", {
      url: opts.url,
      ...(opts.secretToken ? { secret_token: opts.secretToken } : {}),
      allowed_updates: opts.allowedUpdates ?? ["message", "callback_query"],
      drop_pending_updates: opts.dropPendingUpdates ?? false,
    });
  }

  async setMyCommands(commands: readonly TelegramBotCommand[] = BOT_COMMANDS): Promise<void> {
    await this.request("setMyCommands", { commands });
  }

  async getUpdates(opts: { offset?: number; timeout?: number; allowedUpdates?: string[]; signal?: AbortSignal } = {}): Promise<unknown[]> {
    const body: Record<string, unknown> = {
      timeout: opts.timeout ?? 25,
      allowed_updates: opts.allowedUpdates ?? ["message", "callback_query"],
    };
    if (opts.offset !== undefined) body.offset = opts.offset;
    const payload = await this.request<{ ok?: boolean; result?: unknown[] }>("getUpdates", body, opts.signal);
    return Array.isArray(payload.result) ? payload.result : [];
  }

  async sendChatAction(chatId: string, action: TelegramChatAction = "typing"): Promise<void> {
    await this.request("sendChatAction", { chat_id: chatId, action });
  }

  async sendMessage(chatId: string, text: string, replyMarkup?: TelegramInlineKeyboard): Promise<void> {
    const chunks = splitTelegramText(text);
    for (const [index, chunk] of chunks.entries()) {
      await this.request("sendMessage", {
        chat_id: chatId,
        text: chunk,
        ...(index === chunks.length - 1 && replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    }
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    await this.request("answerCallbackQuery", { callback_query_id: callbackQueryId, ...(text ? { text } : {}) });
  }

  async getFile(fileId: string): Promise<TelegramFile> {
    const response = await this.request<{ ok?: boolean; result?: { file_id?: string; file_path?: string; file_size?: number } }>("getFile", {
      file_id: fileId,
    });
    if (!response.ok || !response.result?.file_path) throw new Error("telegram file unavailable");
    return { fileId: response.result.file_id ?? fileId, filePath: response.result.file_path, fileSize: response.result.file_size };
  }

  async downloadFile(filePath: string): Promise<Buffer> {
    const response = await fetch(`${this.baseUrl}/file/bot${this.botToken}/${filePath}`, {
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error("telegram file download failed");
    return Buffer.from(await response.arrayBuffer());
  }

  private async request<T = unknown>(method: string, body?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    const response = await fetch(`${this.baseUrl}/bot${this.botToken}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
      // An explicit signal wins: the poller passes its own long-poll timeout.
      signal: signal ?? AbortSignal.timeout(20_000),
    });
    const payload = (await response.json().catch(() => null)) as (T & { ok?: boolean; description?: string }) | null;
    if (!response.ok || payload?.ok === false) {
      const description = payload?.description ? `: ${payload.description}` : "";
      throw new Error(`telegram ${method} failed (${response.status})${description}`);
    }
    if (!payload) throw new Error(`telegram ${method} returned invalid JSON`);
    return payload;
  }
}
