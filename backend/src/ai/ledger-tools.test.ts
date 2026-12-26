import { beforeEach, describe, expect, it } from "vitest";
import { getDb, migrate, type Db } from "../db/client";
import { getCategories } from "../db/categories";
import { insertTxns } from "../db/repo";
import { generateKarim, loadLedger } from "../db/seed-data";
import { TOOLS, type AgentAction } from "./tools";

const today = "2026-11-29";
let db: Db;
let userId: number;
let entryId: number;

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await loadLedger(db, generateKarim(today));
  const categoryId = (await getCategories(db, userId)).find((c) => c.key === "groceries")!.id;
  [entryId] = await insertTxns(db, userId, "ledger-search-test", [{
    date: "2026-12-01", amount: 12345, type: "expense", categoryId,
    merchantNorm: "test market", note: "private ٢٥٠", source: "form",
  }]);
});

function run(name: string, args: unknown, actions: AgentAction[] = []) {
  return TOOLS.find((tool) => tool.name === name)!.run({
    db, userId, today, locale: "en", onAction: (action) => actions.push(action),
  }, args);
}

describe("Ledger assistant tools", () => {
  it("searches folded merchant and category names across all dates while keeping notes private", async () => {
    const result = await run("search_records", { filters: { query: "TEST MARKET" } });
    expect(result).toMatchObject({ count: 1, total: 12345, evidenceIds: [entryId] });
    expect(JSON.stringify(result)).not.toContain("private ٢٥٠");
    expect(await run("search_records", { filters: { query: "private 250" } })).toMatchObject({ count: 0 });
    expect(await run("search_records", { filters: { category: "missing" } })).toHaveProperty("error");
  });

  it("requires a matching category when changing type and includes the live revision in proposals", async () => {
    const actions: AgentAction[] = [];
    expect(await run("propose_entry_edit", { entryId, type: "income" }, actions)).toHaveProperty("error");
    expect(actions).toHaveLength(0);
    await run("propose_entry_edit", { entryId, type: "income", categoryKey: "other_income" }, actions);
    await run("propose_entry_undo", { entryId }, actions);
    const revision = (await db.getTxnChannelState(userId, entryId))!.revision;
    expect(actions).toMatchObject([
      { kind: "edit_entry", expectedRevision: revision, type: "income", categoryKey: "other_income" },
      { kind: "delete_entry", expectedRevision: revision },
    ]);
    expect((await db.getTxn(userId, entryId))?.type).toBe("expense");
  });
});
