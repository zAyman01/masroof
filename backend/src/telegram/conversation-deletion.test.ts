import { describe, expect, it, vi } from "vitest";
import { getDb, migrate } from "../db/client";
import { createUserForAuthAccount } from "../db/repo";
import { TelegramApi, type TelegramInlineKeyboard } from "./api";
import { processTelegramUpdate, type TelegramDeps } from "./handler";

describe("Telegram conversation deletion", () => {
  it("sends all preview chunks before offering confirmation", async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    const userId = await createUserForAuthAccount(db, "tg-delete-long", { name: "Ali", language: "ar", salary: 1_000_000, payDay: 1 });
    await db.telegramStore.linkTelegram(userId, "333", 100);
    const conversation = await db.telegramStore.createConversation(userId, "telegram", "333", 100);
    for (let i = 0; i < 20; i++) {
      await db.personalMemoryStore.create(userId, { text: `${i} ${"س".repeat(240)}`, source: "explicit", conversationIds: [String(conversation.id)] });
    }
    const sent: { text: string; markup?: TelegramInlineKeyboard }[] = [];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (String(url).endsWith("/sendMessage")) {
        const body = JSON.parse(String(init?.body)) as { text: string; reply_markup?: TelegramInlineKeyboard };
        sent.push({ text: body.text, markup: body.reply_markup });
      }
      return Response.json({ ok: true });
    });
    try {
      await processTelegramUpdate({
        update_id: 1,
        callback_query: { id: "cb", from: { id: "333" }, data: `conv:select:${conversation.id.toString(36)}`, message: { message_id: 1, chat: { id: "333", type: "private" } } },
      }, { db, telegramStore: db.telegramStore, telegram: new TelegramApi("test"), getClient: () => { throw new Error("Unexpected model call"); }, now: () => new Date() });
    } finally {
      fetchMock.mockRestore();
    }
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.every((message) => Array.from(message.text).length <= 4096)).toBe(true);
    expect(sent.slice(0, -1).every((message) => !message.markup)).toBe(true);
    expect(sent.at(-1)?.markup?.inline_keyboard[0]?.[0]?.callback_data).toMatch(/^conv:del:/);
    expect(sent.map((message) => message.text).join("")).toContain(`19 ${"س".repeat(240)}`);
  });

  it("previews only owned conversations and requires confirmation of the current memory list", async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    const profile = { name: "Ali", language: "en" as const, salary: 1_000_000, payDay: 1 };
    const userId = await createUserForAuthAccount(db, "tg-delete-owner", profile);
    const otherId = await createUserForAuthAccount(db, "tg-delete-other", profile);
    await db.telegramStore.linkTelegram(userId, "111", 100);
    const selected = await db.telegramStore.createConversation(userId, "telegram", "111", 100);
    const other = await db.telegramStore.createConversation(otherId, "telegram", "222", 100);
    const web = await db.telegramStore.createConversation(userId, "web", null, 100);
    await db.telegramStore.appendConversationMessage(userId, "telegram", selected.id, "user", "My topic", 101);
    await db.personalMemoryStore.create(userId, { text: "First memory", source: "explicit", conversationIds: [String(selected.id)] });

    const sent: { text: string; markup?: TelegramInlineKeyboard }[] = [];
    const telegram = {
      answerCallbackQuery: async () => undefined,
      sendMessage: async (_chatId: string, text: string, markup?: TelegramInlineKeyboard) => { sent.push({ text, markup }); },
    } as unknown as TelegramApi;
    const deps: TelegramDeps = {
      db, telegramStore: db.telegramStore, telegram,
      getClient: () => { throw new Error("Unexpected model call"); },
      now: () => new Date("2026-12-05T10:00:00Z"),
    };
    const callback = (data: string) => processTelegramUpdate({
      update_id: 1,
      callback_query: { id: "cb", from: { id: "111" }, data, message: { message_id: 1, chat: { id: "111", type: "private" } } },
    }, deps);
    await processTelegramUpdate({
      update_id: 1, message: { message_id: 1, chat: { id: "111", type: "private" }, from: { id: "111" }, text: "/conversations" },
    }, deps);
    expect(sent.at(-1)?.markup?.inline_keyboard.flat().map((b) => b.callback_data)).toEqual([
      `conv:select:${selected.id.toString(36)}`,
    ]);
    await callback(`conv:select:${other.id.toString(36)}`);
    expect(sent.at(-1)?.text).toContain("not found");
    await callback(`conv:select:${web.id.toString(36)}`);
    expect(sent.at(-1)?.text).toContain("not found");
    await callback(`conv:select:${selected.id.toString(36)}`);
    expect(sent.at(-1)?.text).toContain("My topic");
    expect(sent.at(-1)?.text).toContain("First memory");
    const confirm = sent.at(-1)?.markup?.inline_keyboard[0]?.[0]?.callback_data ?? "";
    expect(Buffer.byteLength(confirm)).toBeLessThanOrEqual(64);
    await callback("conv:cancel");
    expect(await db.telegramStore.getConversation(userId, "telegram", selected.id)).not.toBeNull();
    await db.personalMemoryStore.create(userId, { text: "New memory", source: "explicit", conversationIds: [String(selected.id)] });
    await callback(confirm);
    expect(sent.at(-1)?.text).toContain("New memory");
    expect(await db.telegramStore.getConversation(userId, "telegram", selected.id)).not.toBeNull();
    await callback(sent.at(-1)!.markup!.inline_keyboard[0]![0]!.callback_data!);
    expect(await db.telegramStore.getConversation(userId, "telegram", selected.id)).toBeNull();
    expect(await db.telegramStore.getConversation(otherId, "telegram", other.id)).not.toBeNull();
    expect(await db.telegramStore.getConversation(userId, "web", web.id)).not.toBeNull();
    expect((await db.personalMemoryStore.list(userId)).memories).toHaveLength(0);
  });
});
