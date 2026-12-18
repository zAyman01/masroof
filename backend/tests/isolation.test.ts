import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "@/app";
import type { VerifyToken } from "@/auth/verify";
import type { AgentModel, ChatContent, ChatPart } from "@/ai/model";
import { getCategories } from "@/db/categories";
import { getDb, migrate, type Db } from "@/db/client";
import { createUserForAuthAccount, getFindingStates, getTxn, insertTxns, listTxns, upsertGoal } from "@/db/repo";
import { generateKarim, loadLedger } from "@/db/seed-data";
import { handleAgent } from "@/routes/agent/handler";
import { getFindings } from "@/services/coach";

const TODAY = "2026-11-29";
const ALL = ["2000-01-01", "2999-12-31"] as const;
const B_AMOUNTS = [123_457, 98_761, 45_679];

const fakeVerify: VerifyToken = async (t) => {
  if (!t.startsWith("ok:")) throw new Error("bad token");
  return { authAccountId: t.slice(3) };
};

let db: Db;
let app: ReturnType<typeof createApp>;
let aId: number;
let bId: number;
let aTxnIds: number[];
let bTxnIds: number[];
/** B's own ids now, including salary rows the snapshot adds on first read. */
const bOwnIds = async () => (await listTxns(db, bId, ...ALL)).map((t) => t.id);
let aFindingKeys: string[];

const as = (who: "a" | "b") => ({ authorization: `Bearer ok:auth-${who}` });
const get = async (path: string, who: "a" | "b" = "b") => {
  const res = await app.request(path, { headers: as(who) });
  expect(res.status, path).toBe(200);
  return res.json();
};
const send = (method: string, path: string, body: unknown, who: "a" | "b" = "b") =>
  app.request(path, {
    method,
    headers: { ...as(who), "content-type": "application/json" },
    body: JSON.stringify(body),
  });

beforeAll(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  app = createApp({ getDb: async () => db, verify: fakeVerify });

  aId = await loadLedger(db, generateKarim(TODAY), "auth-a");
  aTxnIds = (await listTxns(db, aId, ...ALL)).map((t) => t.id);
  aFindingKeys = (await getFindings(db, aId, TODAY)).findings.map((f) => f.key);

  bId = await createUserForAuthAccount(db, "auth-b", { name: "Bilal", language: "en", salary: 900_000, payDay: 1 });
  const cat = Object.fromEntries((await getCategories(db)).map((c) => [c.key, c.id]));
  bTxnIds = await insertTxns(
    db,
    bId,
    "b-seed",
    B_AMOUNTS.map((amount, i) => ({
      date: `2026-11-0${i + 2}`,
      amount,
      type: "expense" as const,
      categoryId: cat.groceries,
      merchantNorm: "kiosk",
      note: "",
      source: "form" as const,
    })),
  );
  await upsertGoal(db, bId, { name: "Bike", target: 500_000, saved: 0, deadline: null, monthlyContribution: 0 });
});

describe("two-user isolation", () => {
  it("setup: A has data, B's amounts are not A's", async () => {
    const aTxns = await listTxns(db, aId, ...ALL);
    expect(aTxns.length).toBeGreaterThan(10);
    expect(aFindingKeys.length).toBeGreaterThan(0);
    for (const amount of B_AMOUNTS) expect(aTxns.some((t) => t.amount === amount)).toBe(false);
  });

  it("GET /api/ledger lists only B's transactions", async () => {
    const { rows } = await get(`/api/ledger?today=${TODAY}`);
    const ids: number[] = rows.map((r: { id: number }) => r.id);
    expect(ids).toEqual(expect.arrayContaining(bTxnIds));
    expect([...ids].sort()).toEqual((await bOwnIds()).sort());
    for (const id of aTxnIds) expect(ids).not.toContain(id);
  });

  it("GET /api/dashboard shows only B's transactions", async () => {
    const body = await get(`/api/dashboard?today=${TODAY}`);
    const ids = body.ledgerRows.map((r: { id: number }) => r.id);
    const own = await bOwnIds();
    for (const id of ids) expect(own).toContain(id);
    for (const id of aTxnIds) expect(ids).not.toContain(id);
  });

  it("GET /api/goals shows only B's goal", async () => {
    const { goals } = await get("/api/goals");
    expect(goals.map((g: { name: string }) => g.name)).toEqual(["Bike"]);
  });

  it("GET /api/insights shows none of A's findings", async () => {
    const { findings } = await get(`/api/insights?today=${TODAY}`);
    for (const f of findings) expect(aFindingKeys).not.toContain(f.key);
  });

  it("POST /api/findings on A's finding key leaves A's state unchanged", async () => {
    const before = await getFindingStates(db, aId);
    for (const key of aFindingKeys) {
      const res = await send("POST", "/api/findings", { key, action: "dismiss" });
      expect(res.status).toBe(404);
    }
    expect(await getFindingStates(db, aId)).toEqual(before);
  });

  it("DELETE / PATCH on A's transaction id is 404 and A's row survives", async () => {
    const target = aTxnIds[0];
    expect((await send("DELETE", `/api/entries/${target}`, undefined)).status).toBe(404);
    expect((await send("PATCH", `/api/entries/${target}`, { restore: true })).status).toBe(404);
    // The row survives. The ledger is served a page at a time, so the assertion is against the
    // database: the page the API returns may not reach this row.
    const surviving = (await listTxns(db, aId, ...ALL)).map((t) => t.id);
    expect(surviving).toContain(target);
  });

  it("GET /api/settings returns B's profile and fixed items only", async () => {
    const body = await get("/api/settings");
    expect(body).toMatchObject({ name: "Bilal", salary: 900_000, payDay: 1, fixedItems: [] });
  });

  it("a custom category is private to its owner", async () => {
    const created = await send("POST", "/api/categories", { name: "Gym", kind: "expense", nature: "variable" });
    expect(created.status).toBe(201);
    const { category } = await created.json();

    const bCats = (await get("/api/categories")).categories;
    expect(bCats.some((c: { id: number }) => c.id === category.id)).toBe(true);
    const aCats = (await get("/api/categories", "a")).categories;
    expect(aCats.some((c: { id: number }) => c.id === category.id)).toBe(false);

    // A cannot rename, re-nature or archive B's category.
    expect((await send("PATCH", `/api/categories/${category.id}`, { name: "Taken" }, "a")).status).toBe(404);
    expect((await send("PATCH", `/api/categories/${category.id}`, { archived: true }, "a")).status).toBe(404);
    // The seeded list is immutable for everyone.
    const seeded = bCats.find((c: { custom: boolean }) => !c.custom);
    expect((await send("PATCH", `/api/categories/${seeded.id}`, { name: "Mine now" })).status).toBe(404);
  });

  it("re-creating the same category name reuses the row, and archive is reversible", async () => {
    const first = await (await send("POST", "/api/categories", { name: "Courses", kind: "expense" })).json();
    const second = await (await send("POST", "/api/categories", { name: "  courses ", kind: "expense" })).json();
    expect(second.category.id).toBe(first.category.id);

    expect((await send("PATCH", `/api/categories/${first.category.id}`, { archived: true })).status).toBe(200);
    const archived = (await get("/api/categories")).categories.find((c: { id: number }) => c.id === first.category.id);
    expect(archived.archived).toBe(true);
    // Typing the same name again restores it instead of making a duplicate.
    const restored = await (await send("POST", "/api/categories", { name: "Courses", kind: "expense" })).json();
    expect(restored.category.id).toBe(first.category.id);
    expect(restored.category.archived).toBe(false);
  });

  it("changing a category's nature keeps past records' nature", async () => {
    const { category } = await (await send("POST", "/api/categories", { name: "Padel", kind: "expense", nature: "variable" })).json();
    const [txnId] = await insertTxns(db, bId, "b-padel", [
      { date: "2026-11-10", amount: 12_345, type: "expense", categoryId: category.id, merchantNorm: "padel", note: "", source: "form" },
    ]);
    expect((await getTxn(db, bId, txnId!))?.nature).toBe("variable");

    expect((await send("PATCH", `/api/categories/${category.id}`, { nature: "fixed" })).status).toBe(200);
    // The record keeps the nature it was reported with; only new ones use the new one.
    expect((await getTxn(db, bId, txnId!))?.nature).toBe("variable");
  });

  it("agent month_summary for B cites only B's transactions", async () => {
    const steps: ChatPart[][] = [
      [{ functionCall: { id: "c1", name: "month_summary", args: { cycle_offset: 0 } } }],
      [{ text: "Here is your month." }],
    ];
    const seen: string[] = [];
    const model: AgentModel = {
      async chat(req) {
        seen.push(JSON.stringify(req.contents));
        return { role: "model", parts: steps.shift() ?? [{ text: "Done." }] } satisfies ChatContent;
      },
      async generateJson() {
        return "{}";
      },
    };
    const req = new Request("http://localhost/api/agent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ history: [{ role: "user", text: "Summarize my month" }] }),
    });
    const res = await handleAgent(req, bId, {
      getDb: () => db,
      getClient: () => model,
      now: () => new Date(Date.UTC(2026, 10, 29, 10)),
    });
    expect(res.status).toBe(200);
    const { evidenceIds } = await res.json();
    expect(evidenceIds.length).toBeGreaterThan(0);
    const own = await bOwnIds();
    for (const id of evidenceIds) expect(own).toContain(id);
    expect(seen.at(-1)).toContain("month_summary");
  });
});
