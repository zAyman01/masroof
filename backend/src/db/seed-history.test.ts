import { describe, expect, it } from "vitest";
import { getDb, migrate } from "./client";
import { createUser, listTxns } from "./repo";
import { generateHistoricalTxns, loadHistoricalTxns } from "./seed-history";

describe("seed-history", () => {
  it("generates deterministic records strictly before beforeDate across 2022-2026", () => {
    const a = generateHistoricalTxns({ startYear: 2022, beforeDate: "2026-05-20", payDay: 21 });
    const b = generateHistoricalTxns({ startYear: 2022, beforeDate: "2026-05-20", payDay: 21 });
    expect(a).toEqual(b);

    const years = new Set(a.map((t) => t.date.slice(0, 4)));
    expect([...years].sort()).toEqual(["2022", "2023", "2024", "2025", "2026"]);
    expect(a.every((t) => t.date < "2026-05-20")).toBe(true);
    expect(a.some((t) => t.type === "income")).toBe(true);
    expect(a.some((t) => t.type === "expense")).toBe(true);
  });

  it("loads idempotently into the database", async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    const userId = await createUser(db, { name: "Demo", language: "ar", salary: 1_800_000, payDay: 21 });
    const txns = generateHistoricalTxns({ startYear: 2023, beforeDate: "2026-05-20", payDay: 21 });

    await loadHistoricalTxns(db, userId, txns);
    const first = await listTxns(db, userId, "2023-01-01", "2026-05-19");
    expect(first).toHaveLength(txns.length);

    // Re-running does not duplicate any rows.
    await loadHistoricalTxns(db, userId, txns);
    const second = await listTxns(db, userId, "2023-01-01", "2026-05-19");
    expect(second).toHaveLength(txns.length);
  });
});
