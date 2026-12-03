import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import type { Draft } from "../ai/postprocess";
import { getDb, migrate } from "../db/client";
import { createUserForAuth } from "../db/repo";
import { splitTelegramText } from "./api";
import { applyDraftEdit, computeCorrected, recomputeDraftFlags } from "./drafts";
import { extractAudio, extractImage } from "./media";
import { MemoryTelegramStore } from "./memory-store";

const draft: Draft = {
  draftId: "d0",
  amount: 25000,
  type: "expense",
  categoryKey: "groceries",
  merchantNorm: "Carrefour",
  note: "groceries",
  date: "2026-12-02",
  confidence: 1,
  flags: [],
};

describe("Telegram drafts", () => {
  it("edits amounts without saving and recomputes validity", () => {
    const edited = applyDraftEdit([draft], 0, "amount", "125.50", "2026-12-02");
    expect(edited?.[0].amount).toBe(12550);
    expect(recomputeDraftFlags({ ...draft, amount: 0 }, "2026-12-02")).toContain("amount_invalid");
  });

  it("removes one draft and preserves category corrections", () => {
    expect(applyDraftEdit([draft], 0, "remove", "")).toEqual([]);
    const corrected = computeCorrected([draft], [{ ...draft, categoryKey: "other" }]);
    expect(corrected).toEqual([{ merchantNorm: "Carrefour", categoryKey: "other" }]);
  });
});

describe("Telegram media", () => {
  it("extracts native voice and the largest photo without reading content", () => {
    const audio = extractAudio({
      message_id: 1,
      chat: { id: "1", type: "private" },
      voice: { file_id: "voice", duration: 4, mime_type: "audio/ogg", file_size: 100 },
    });
    expect(audio).toMatchObject({ fileId: "voice", mimeType: "audio/ogg" });

    const image = extractImage({
      message_id: 2,
      chat: { id: "1", type: "private" },
      photo: [
        { file_id: "small", width: 100, height: 100 },
        { file_id: "large", width: 1000, height: 1000 },
      ],
    });
    expect(image?.fileId).toBe("large");
  });
});

describe("Telegram formatting and persistence", () => {
  it("splits on Unicode code points", () => {
    const text = `${"a".repeat(4096)}😀`;
    const chunks = splitTelegramText(text);
    expect(chunks.join("")).toBe(text);
    expect(Array.from(chunks[0]).length).toBe(4096);
    expect(chunks[1]).toBe("😀");
  });

  it("deduplicates update ids and consumes link tokens once", async () => {
    const store = new MemoryTelegramStore();
    expect(await store.claimTelegramUpdate(7, 1)).toBe(true);
    expect(await store.claimTelegramUpdate(7, 1)).toBe(false);

    await store.createTelegramLinkToken(3, "hash", 100, 1);
    expect(await store.consumeTelegramLinkToken("hash", 2)).toBe(3);
    expect(await store.consumeTelegramLinkToken("hash", 2)).toBeNull();
  });

  it("reads and unlinks a user's telegram chat by userId", async () => {
    const store = new MemoryTelegramStore();
    expect(await store.getTelegramLinkByUserId(1)).toBeNull();
    await store.linkTelegram(1, "987654", 12345);
    expect(await store.getTelegramLinkByUserId(1)).toEqual({ chatId: "987654", createdAt: 12345 });
    expect(await store.unlinkTelegramByUserId(1)).toBe(true);
    expect(await store.getTelegramLinkByUserId(1)).toBeNull();
    expect(await store.findTelegramUserId("987654")).toBeNull();
  });
});

describe("Telegram HTTP routes", () => {
  it("exposes telegram status and unlink routes cleanly", async () => {
    const prevToken = process.env.TELEGRAM_BOT_TOKEN;
    const prevUser = process.env.TELEGRAM_BOT_USERNAME;
    const prevSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    process.env.TELEGRAM_BOT_TOKEN = "123456:test-token";
    process.env.TELEGRAM_BOT_USERNAME = "@Masroof_tel_bot";
    process.env.TELEGRAM_WEBHOOK_SECRET = "test_secret_123";

    try {
      const db = await getDb(":memory:");
      await migrate(db);
      const userId = await createUserForAuth(db, "tg-user", { name: "Nour", language: "ar", salary: 1_000_000, payDay: 1 });
      const app = createApp({
        getDb: async () => db,
        verify: async (token) => ({ authId: token === "ok" ? "tg-user" : "other" }),
      });

      const statusBefore = await app.request("/api/telegram/status", { headers: { authorization: "Bearer ok" } });
      expect(statusBefore.status).toBe(200);
      expect(await statusBefore.json()).toEqual({
        configured: true,
        botUsername: "Masroof_tel_bot",
        botUrl: "https://t.me/Masroof_tel_bot",
        linked: false,
        linkedAt: null,
      });

      await db.telegramStore.linkTelegram(userId, "555111", 777);
      const statusLinked = await app.request("/api/telegram/status", { headers: { authorization: "Bearer ok" } });
      expect(await statusLinked.json()).toMatchObject({ linked: true, linkedAt: 777 });

      const unlinked = await app.request("/api/telegram/link", { method: "DELETE", headers: { authorization: "Bearer ok" } });
      expect(unlinked.status).toBe(200);
      expect(await unlinked.json()).toEqual({ ok: true, unlinked: true });

      const statusAfter = await app.request("/api/telegram/status", { headers: { authorization: "Bearer ok" } });
      expect(await statusAfter.json()).toMatchObject({ linked: false, linkedAt: null });

      const unauthorizedWebhook = await app.request("/telegram/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": "wrong" },
        body: JSON.stringify({ update_id: 42 }),
      });
      expect(unauthorizedWebhook.status).toBe(401);

      const validWebhook = await app.request("/telegram/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": "test_secret_123" },
        body: JSON.stringify({ update_id: 42 }),
      });
      expect(validWebhook.status).toBe(200);
      expect(await validWebhook.json()).toEqual({ ok: true });
    } finally {
      if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
      else process.env.TELEGRAM_BOT_TOKEN = prevToken;
      if (prevUser === undefined) delete process.env.TELEGRAM_BOT_USERNAME;
      else process.env.TELEGRAM_BOT_USERNAME = prevUser;
      if (prevSecret === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
      else process.env.TELEGRAM_WEBHOOK_SECRET = prevSecret;
    }
  });
});
