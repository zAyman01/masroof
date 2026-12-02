export type TelegramInlineButton = { text: string; callback_data?: string; url?: string };
export type TelegramInlineKeyboard = { inline_keyboard: TelegramInlineButton[][] };

export type TelegramFile = { fileId: string; filePath: string; fileSize?: number };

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
    const response = await fetch(`${this.baseUrl}/file/bot${this.botToken}/${filePath}`);
    if (!response.ok) throw new Error("telegram file download failed");
    return Buffer.from(await response.arrayBuffer());
  }

  private async request<T = unknown>(method: string, body: Record<string, unknown>): Promise<T> {
    const response = await fetch(`${this.baseUrl}/bot${this.botToken}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`telegram ${method} failed`);
    const payload = (await response.json()) as T & { ok?: boolean };
    if (payload.ok === false) throw new Error(`telegram ${method} failed`);
    return payload;
  }
}
