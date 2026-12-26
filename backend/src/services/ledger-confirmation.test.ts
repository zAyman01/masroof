import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import { getDb, migrate } from "../db/client";
import { createUserForAuthAccount, listTxns } from "../db/repo";
import { confirmPendingDraft, discardPendingDraft } from "../telegram/drafts";

const now = new Date("2026-12-02T10:00:00Z");
const date = "2026-12-02";
const draft = { draftId: "d1", amount: 25000, type: "expense" as const, categoryKey: "groceries",
  merchantNorm: "Market", note: "food", date, confidence: 1, flags: [] };

async function setup() {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await createUserForAuthAccount(db, "ledger-test", { name: "Test", language: "en", salary: 0, payDay: 1 });
  const app = createApp({ getDb: async () => db, verify: async () => ({ authAccountId: "ledger-test" }) });
  const post = (path: string, body: unknown, key?: string) => app.request(path, {
    method: "POST", headers: { authorization: "Bearer test", "content-type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}) }, body: JSON.stringify(body),
  });
  const rows = () => listTxns(db, userId, "2026-01-01", "2026-12-31");
  return { db, userId, post, rows };
}

describe("Ledger confirmations", () => {
  it("replays app edits and deletes once and rejects stale previews", async () => {
    const { db, userId, post, rows } = await setup();
    const saved = await post("/api/entries", { batchId: "app-batch", entries: [draft] });
    expect(saved.status).toBe(200);
    const [entryId] = (await saved.json() as { ids: number[] }).ids;
    const revision = (await db.getTxnChannelState(userId, entryId!))!.revision;
    const edit = { kind: "edit_entry", entryId, expectedRevision: revision, date, amount: 30000,
      type: "expense", categoryKey: "groceries", merchantNorm: "Market", note: "edited",
      previous: { date, amount: 25000, type: "expense", categoryKey: "groceries", merchantNorm: "market", note: "food" } };
    const key = randomUUID();
    const confirm = (action: unknown, id: string) => post("/api/assistant-actions/confirm", action, id);
    expect((await confirm({ ...edit, previous: { ...edit.previous, amount: 1 } }, randomUUID())).status).toBe(409);
    expect((await confirm(edit, key)).status).toBe(200);
    expect((await confirm(edit, key)).status).toBe(200);
    expect((await confirm(edit, randomUUID())).status).toBe(409);
    expect((await rows()).reduce((sum, row) => sum + row.amount, 0)).toBe(30000);
    const deletion = { kind: "delete_entry", entryId, expectedRevision: (await db.getTxnChannelState(userId, entryId!))!.revision,
      date, amount: 30000, merchantNorm: "market", note: "edited", categoryKey: "groceries" };
    const deleteKey = randomUUID();
    expect((await confirm({ ...deletion, amount: 1 }, randomUUID())).status).toBe(409);
    expect((await confirm(deletion, deleteKey)).status).toBe(200);
    expect((await confirm(deletion, deleteKey)).status).toBe(200);
    expect((await confirm(deletion, randomUUID())).status).toBe(409);
    expect(await rows()).toHaveLength(0);
  });

  it("rolls back Telegram drafts when an action is stale and saves a valid batch once", async () => {
    const { db, userId, rows } = await setup();
    const category = (await db.listCategories()).find(c => c.key === "groceries")!;
    const [entryId] = await db.insertTxns(userId, "initial", [{ date, amount: 10000, type: "expense",
      categoryId: category.id, merchantNorm: "market", note: "initial", source: "form" }]);
    const revision = (await db.getTxnChannelState(userId, entryId!))!.revision;
    const action = { kind: "edit_entry" as const, entryId: entryId!, expectedRevision: revision + 1,
      date, amount: 20000, type: "expense" as const, categoryKey: "groceries", merchantNorm: "Market", note: "edited",
      previous: { date, amount: 10000, type: "expense" as const, categoryKey: "groceries", merchantNorm: "market", note: "initial" } };
    await db.telegramStore.savePendingDraft({ userId, channel: "telegram", address: "chat", batchId: "tg-batch",
      source: "text", originalDrafts: [draft], editedDrafts: [draft], pendingActions: [action],
      evidenceIds: [], status: "open", expiresAt: 2_000_000_000 }, 100);
    await expect(confirmPendingDraft(db, db.telegramStore, userId, "chat", now)).rejects.toThrow();
    expect((await rows()).reduce((sum, row) => sum + row.amount, 0)).toBe(10000);
    await db.telegramStore.updatePendingDraft(userId, "chat", { pendingActions: [{ ...action, expectedRevision: revision }] }, 100);
    const result = await confirmPendingDraft(db, db.telegramStore, userId, "chat", now);
    expect(result?.savedIds).toHaveLength(1);
    expect(await confirmPendingDraft(db, db.telegramStore, userId, "chat", now)).toBeNull();
    expect((await rows()).reduce((sum, row) => sum + row.amount, 0)).toBe(45000);
  });

  it("leaves the ledger unchanged when a Telegram draft is declined", async () => {
    const { db, userId, rows } = await setup();
    await db.telegramStore.savePendingDraft({ userId, channel: "telegram", address: "chat", batchId: "declined",
      source: "text", originalDrafts: [draft], editedDrafts: [draft], pendingActions: [],
      evidenceIds: [], status: "open", expiresAt: 2_000_000_000 }, 100);
    await discardPendingDraft(db, db.telegramStore, userId, "chat");
    expect(await confirmPendingDraft(db, db.telegramStore, userId, "chat", now)).toBeNull();
    expect(await rows()).toHaveLength(0);
  });
});
