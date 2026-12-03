import { beforeEach, describe, expect, it } from "vitest";
import { getCategories } from "@/db/categories";
import { getDb, migrate, type Db } from "@/db/client";
import { createUser, getMerchantMemory, insertEvidence, insertTxns, listEvidenceForTxns, listTxns } from "@/db/repo";
import { handleDeleteEntry, handlePatchEntry } from "./[id]/handler";
import { handleEntries, type EntriesDeps } from "./handler";

let db: Db;
let userId: number;
let cat: Record<string, number>;

const deps = (): EntriesDeps => ({ getDb: () => db, now: () => new Date(Date.UTC(2026, 2, 10, 12)) });

function entry(over: Record<string, unknown> = {}) {
  return {
    draftId: "d0",
    amount: 25000,
    type: "expense",
    categoryKey: "groceries",
    merchantNorm: "carrefour",
    note: "weekly",
    date: "2026-03-10",
    confidence: 0.9,
    flags: [],
    ...over,
  };
}

function post(body: unknown): Request {
  return new Request("http://localhost/api/entries", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function patch(body: unknown): Request {
  return new Request("http://localhost/api/entries/1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const rows = () => listTxns(db, userId, "2026-01-01", "2026-12-31");

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  cat = Object.fromEntries((await getCategories(db)).map((c) => [c.key, c.id]));
  userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
});

describe("POST /api/entries", async () => {
  it("saves a batch and returns ids", async () => {
    const res = await handleEntries(post({ batchId: "b1", entries: [entry(), entry({ amount: 5000 })] }), userId, deps());
    expect(res.status).toBe(200);
    const { ids } = await res.json();
    expect(ids).toHaveLength(2);
    expect((await rows()).map((t) => [t.id, t.amount, t.source])).toEqual([
      [ids[0], 25000, "form"],
      [ids[1], 5000, "form"],
    ]);
  });

  it("same batchId twice gives the same ids and one set of rows (double-tapped Confirm)", async () => {
    const body = { batchId: "dbl", entries: [entry(), entry({ amount: 777 })] };
    const a = await (await handleEntries(post(body), userId, deps())).json();
    const b = await (await handleEntries(post(body), userId, deps())).json();
    expect(b.ids).toEqual(a.ids);
    expect((await rows())).toHaveLength(2);
  });

  it("attaches each receipt photo to every record in the batch, once", async () => {
    const [a, b] = await insertEvidence(db, userId, [
      { storagePath: `${userId}/a.jpg`, mimeType: "image/jpeg", sizeBytes: 10 },
      { storagePath: `${userId}/b.jpg`, mimeType: "image/jpeg", sizeBytes: 10 },
    ]);
    const body = { batchId: "ev", entries: [entry(), entry({ amount: 5000 })], evidenceIds: [a.id, b.id] };
    const first = await (await handleEntries(post(body), userId, deps())).json();
    expect(first.ids).toHaveLength(2);
    expect((await listEvidenceForTxns(db, userId, first.ids))).toHaveLength(4);

    const replay = await (await handleEntries(post(body), userId, deps())).json();
    expect(replay.ids).toEqual(first.ids);
    expect((await listEvidenceForTxns(db, userId, first.ids))).toHaveLength(4);
  });

  it("rejects an unknown or another user's evidence id", async () => {
    const omar = await createUser(db, { name: "Omar", language: "en", salary: 0, payDay: 1 });
    const [other] = await insertEvidence(db, omar, [{ storagePath: "x/a.jpg", mimeType: "image/jpeg", sizeBytes: 10 }]);
    for (const evidenceIds of [[other.id], [9999]]) {
      const res = await handleEntries(post({ batchId: "ev2", entries: [entry()], evidenceIds }), userId, deps());
      expect(res.status).toBe(400);
    }
    expect((await rows())).toHaveLength(0);
  });

  it("stores the request source", async () => {
    await handleEntries(post({ batchId: "v", source: "voice", entries: [entry()] }), userId, deps());
    expect((await rows())[0].source).toBe("voice");
  });

  it.each([0, -5, 12.5, "250"])("rejects amount %s with 400 and saves nothing", async (amount) => {
    const res = await handleEntries(post({ batchId: "b", entries: [entry(), entry({ amount })] }), userId, deps());
    expect(res.status).toBe(400);
    expect((await rows())).toHaveLength(0);
  });

  it.each([
    ["unknown category", { categoryKey: "nope" }],
    ["income category on expense", { categoryKey: "salary" }],
    ["expense category on income", { type: "income", categoryKey: "groceries" }],
    ["impossible date", { date: "2026-02-30" }],
    ["bad date format", { date: "10/03/2026" }],
    ["long note", { note: "x".repeat(201) }],
    ["long merchant", { merchantNorm: "x".repeat(61) }],
    ["bad type", { type: "transfer" }],
  ])("rejects %s with 400", async (_name, over) => {
    const res = await handleEntries(post({ batchId: "b", entries: [entry(over)] }), userId, deps());
    expect(res.status).toBe(400);
    expect((await rows())).toHaveLength(0);
  });

  it("accepts income with an income category", async () => {
    const res = await handleEntries(post({ batchId: "i", entries: [entry({ type: "income", categoryKey: "other_income" })] }), userId, deps());
    expect(res.status).toBe(200);
  });

  it.each([
    ["empty batchId", { batchId: "", entries: [entry()] }],
    ["long batchId", { batchId: "b".repeat(101), entries: [entry()] }],
    ["no entries", { batchId: "b", entries: [] }],
    ["21 entries", { batchId: "b", entries: Array.from({ length: 21 }, () => entry()) }],
    ["bad source", { batchId: "b", source: "salary", entries: [entry()] }],
    ["not an object", [1, 2]],
  ])("rejects %s with 400", async (_name, body) => {
    const res = await handleEntries(post(body), userId, deps());
    expect(res.status).toBe(400);
  });

  it("rejects invalid JSON with 400", async () => {
    const req = new Request("http://localhost/api/entries", { method: "POST", body: "{nope" });
    expect((await handleEntries(req, userId, deps())).status).toBe(400);
  });

  it("normalizes the merchant server-side", async () => {
    await handleEntries(post({ batchId: "n", entries: [entry({ merchantNorm: "  Carrefour   MAADI " })] }), userId, deps());
    expect((await rows())[0].merchantNorm).toBe("carrefour maadi");
  });

  it("a corrected category writes merchant memory", async () => {
    const res = await handleEntries(
      post({
        batchId: "m",
        entries: [entry({ categoryKey: "eating_out", merchantNorm: "uber" })],
        corrected: [{ merchantNorm: "Uber", categoryKey: "eating_out" }],
      }),
      userId,
      deps(),
    );
    expect(res.status).toBe(200);
    expect(await getMerchantMemory(db, userId, "uber")).toBe(cat.eating_out);
  });

  it("ignores corrections with an empty merchant or unknown category", async () => {
    const res = await handleEntries(
      post({
        batchId: "m2",
        entries: [entry()],
        corrected: [
          { merchantNorm: "  ", categoryKey: "eating_out" },
          { merchantNorm: "talabat", categoryKey: "nope" },
        ],
      }),
      userId,
      deps(),
    );
    expect(res.status).toBe(200);
    expect(await getMerchantMemory(db, userId, "talabat")).toBeNull();
    expect(await getMerchantMemory(db, userId, "")).toBeNull();
  });

  it("returns 409 when there is no profile", async () => {
    const res = await handleEntries(post({ batchId: "b", entries: [entry()] }), null, deps());
    expect(res.status).toBe(409);
  });
});

describe("DELETE / PATCH /api/entries/[id]", () => {
  async function saveOne(): Promise<number> {
    const { ids } = await (await handleEntries(post({ batchId: "u", entries: [entry()] }), userId, deps())).json();
    return ids[0];
  }

  it("DELETE soft-deletes and PATCH restore brings it back", async () => {
    const id = await saveOne();
    const del = await handleDeleteEntry(String(id), userId, deps());
    expect(del.status).toBe(200);
    expect((await rows())).toHaveLength(0);

    const res = await handlePatchEntry(patch({ restore: true }), String(id), userId, deps());
    expect(res.status).toBe(200);
    expect((await rows()).map((t) => t.id)).toEqual([id]);
  });

  it("DELETE twice is idempotent", async () => {
    const id = await saveOne();
    expect((await handleDeleteEntry(String(id), userId, deps())).status).toBe(200);
    expect((await handleDeleteEntry(String(id), userId, deps())).status).toBe(200);
  });

  it("replaying the batch after undo does not resurrect the row", async () => {
    const id = await saveOne();
    await handleDeleteEntry(String(id), userId, deps());
    await handleEntries(post({ batchId: "u", entries: [entry()] }), userId, deps());
    expect((await rows())).toHaveLength(0);
  });

  it("404 for an unknown id", async () => {
    expect((await handleDeleteEntry("9999", userId, deps())).status).toBe(404);
    expect((await handlePatchEntry(patch({ restore: true }), "9999", userId, deps())).status).toBe(404);
  });

  it("404 for a non-numeric id", async () => {
    expect((await handleDeleteEntry("abc", userId, deps())).status).toBe(404);
    expect((await handlePatchEntry(patch({ restore: true }), "1.5", userId, deps())).status).toBe(404);
  });

  it("404 for another user's transaction", async () => {
    const id = await saveOne();
    const omar = await createUser(db, { name: "Omar", language: "en", salary: 0, payDay: 1 });
    expect((await handleDeleteEntry(String(id), omar, deps())).status).toBe(404);
    expect((await handlePatchEntry(patch({ restore: true }), String(id), omar, deps())).status).toBe(404);
    expect((await rows())).toHaveLength(1);
  });

  it("PATCH rejects invalid patch bodies", async () => {
    const id = await saveOne();
    expect((await handlePatchEntry(patch({ restore: false }), String(id), userId, deps())).status).toBe(400);
    expect((await handlePatchEntry(patch({}), String(id), userId, deps())).status).toBe(400);
    expect((await handlePatchEntry(patch({ amount: -1 }), String(id), userId, deps())).status).toBe(400);
    expect((await handlePatchEntry(patch({ unknownField: 1 }), String(id), userId, deps())).status).toBe(400);
  });

  it("PATCH updates amount, category, date, and note on an owned entry", async () => {
    const id = await saveOne();
    const res = await handlePatchEntry(
      patch({ amount: 315, categoryKey: "eating_out", note: "Lunch with friends", date: "2026-11-28" }),
      String(id),
      userId,
      deps(),
    );
    expect(res.status).toBe(200);
    const updated = (await rows()).find((t) => t.id === id);
    expect(updated).toMatchObject({ amount: 31_500, note: "Lunch with friends", date: "2026-11-28" });

    const omar = await createUser(db, { name: "Omar", language: "en", salary: 0, payDay: 1 });
    expect((await handlePatchEntry(patch({ amount: 100 }), String(id), omar, deps())).status).toBe(404);
  });

  it("409 when there is no profile", async () => {
    expect((await handleDeleteEntry("1", null, deps())).status).toBe(409);
  });
});
