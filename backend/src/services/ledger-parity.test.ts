import { describe, expect, it } from "vitest";
import { TOOLS } from "@/ai/tools";
import { getCategories } from "@/db/categories";
import { getDb, migrate, type Db } from "@/db/client";
import { createUser, insertEvidence, listTxns, listEvidenceForTxns } from "@/db/repo";
import { handleEntries } from "@/routes/entries/handler";
import { handleUndoEntries } from "@/routes/entries/[id]/handler";
import { confirmPendingDraft } from "@/telegram/drafts";
import { processTelegramUpdate, type TelegramDeps } from "@/telegram/handler";
import type { TelegramApi } from "@/telegram/api";

const now = new Date("2026-12-02T10:00:00Z");
const entries = [
  { amount: 12345, type: "expense" as const, categoryKey: "groceries", merchantNorm: "Market", note: "private receipt", date: "2026-12-02" },
  { amount: 25050, type: "expense" as const, categoryKey: "shopping", merchantNorm: "Shop", note: "", date: "2026-12-02" },
];

function request(body: unknown) {
  return new Request("http://localhost/api/entries", { method: "POST", body: JSON.stringify(body) });
}

function telegramDeps(db: Db): TelegramDeps {
  return {
    db, telegramStore: db.telegramStore,
    telegram: { answerCallbackQuery: async () => {}, sendMessage: async () => {} } as unknown as TelegramApi,
    getClient: () => { throw new Error("Unexpected model call"); }, now: () => now,
  };
}

async function save(channel: "form" | "app" | "telegram", db: Db, userId: number, evidenceId: number): Promise<number[]> {
  if (channel !== "telegram") {
    const response = await handleEntries(request({
      batchId: channel, source: channel === "form" ? "form" : "text", entries, evidenceIds: [evidenceId],
    }), userId, { getDb: () => db, now: () => now });
    expect(response.status).toBe(200);
    return (await response.json()).ids;
  }
  const drafts = entries.map((entry, index) => ({ ...entry, draftId: `d${index}`, confidence: 1, flags: [] }));
  await db.telegramStore.linkTelegram(userId, "123", 100);
  await db.telegramStore.savePendingDraft({
    userId, channel: "telegram", address: "123", batchId: channel, source: "text",
    originalDrafts: drafts, editedDrafts: drafts, pendingActions: [], evidenceIds: [evidenceId],
    status: "open", expiresAt: 2_000_000_000,
  }, 100);
  const result = await confirmPendingDraft(db, db.telegramStore, userId, "123", now);
  expect(result).not.toBeNull();
  return result!.savedIds;
}

async function undo(channel: "form" | "app" | "telegram", db: Db, userId: number, ids: number[]) {
  if (channel !== "telegram") {
    const response = await handleUndoEntries(request({ ids }), userId, { getDb: () => db });
    expect(response.status).toBe(200);
    expect((await response.json()).ids).toEqual(ids);
    return;
  }
  await processTelegramUpdate({
    update_id: 1, callback_query: {
      id: "undo", from: { id: "123" }, data: "undo",
      message: { message_id: 1, chat: { id: "123", type: "private" } },
    },
  }, telegramDeps(db));
}

describe("Ledger entry channel parity", () => {
  it.each(["form", "app", "telegram"] as const)("preserves amounts, categories, private evidence and undo via %s", async (channel) => {
    const db = await getDb(":memory:");
    await migrate(db);
    const userId = await createUser(db, { name: "Parity", language: "en", salary: 0, payDay: 1 });
    const [evidence] = await insertEvidence(db, userId, [{ storagePath: `${userId}/receipt.jpg`, mimeType: "image/jpeg", sizeBytes: 10 }]);
    const ids = await save(channel, db, userId, evidence!.id);
    expect(ids).toHaveLength(2);
    const rows = await listTxns(db, userId, "2026-12-02", "2026-12-02");
    const categories = await getCategories(db, userId);
    const categoryId = (key: string) => categories.find((category) => category.key === key)!.id;
    expect(rows.map((row) => [row.amount, row.categoryId])).toEqual(expect.arrayContaining([
      [12345, categoryId("groceries")], [25050, categoryId("shopping")],
    ]));
    expect(await listEvidenceForTxns(db, userId, ids)).toHaveLength(2);

    const search = TOOLS.find((tool) => tool.name === "search_records")!;
    const context = { db, userId, today: "2026-12-02", locale: "en" as const };
    expect(await search.run(context, { filters: { category: "groceries", query: "market" } }))
      .toMatchObject({ count: 1, total: 12345, evidenceIds: [ids[0]], records: { a: { category: "groceries", amount: 12345 } } });
    expect(await search.run(context, { filters: { query: "private receipt" } })).toMatchObject({ count: 0 });
    expect(await search.run(context, { filters: { category: "shopping" } }))
      .toMatchObject({ count: 1, total: 25050, evidenceIds: [ids[1]] });

    await undo(channel, db, userId, ids);
    expect(await listTxns(db, userId, "2026-12-02", "2026-12-02")).toEqual([]);
    expect(await search.run(context, { filters: { category: "groceries" } })).toMatchObject({ count: 0, total: 0 });
  });
});
