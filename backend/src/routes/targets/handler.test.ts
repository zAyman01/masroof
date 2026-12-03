import { beforeEach, describe, expect, it } from "vitest";
import { getDb, migrate, type Db } from "@/db/client";
import { createUser, listTargets } from "@/db/repo";
import { handleDeleteTarget, handlePostTarget, type TargetsDeps } from "./handler";

const TODAY = "2026-11-29";
let db: Db;
let userId: number | null;
const deps = (): TargetsDeps => ({ getDb: () => db, today: () => TODAY });

function post(body: unknown): Request {
  return new Request("http://localhost/api/targets", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
});

describe("POST /api/targets", () => {
  it("409 when no profile", async () => {
    expect((await handlePostTarget(post({ kind: "weekly_allowance", amount: 1500 }), null, deps())).status).toBe(409);
  });

  it("creates weekly_allowance, category_cap, and bill_review targets", async () => {
    const r1 = await handlePostTarget(post({ kind: "weekly_allowance", amount: 1500 }), userId, deps());
    expect(r1.status).toBe(201);
    const r2 = await handlePostTarget(post({ kind: "category_cap", categoryKey: "eating_out", amount: "2,000" }), userId, deps());
    expect(r2.status).toBe(201);
    const r3 = await handlePostTarget(post({ kind: "bill_review", categoryKey: "electricity" }), userId, deps());
    expect(r3.status).toBe(201);

    const rows = await listTargets(db, userId!);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ kind: "weekly_allowance", amount: 150_000, fromCycle: "2026-11-25" });
    expect(rows[1]).toMatchObject({ kind: "category_cap", amount: 200_000 });
    expect(rows[2]).toMatchObject({ kind: "bill_review", amount: null });
  });

  it("400 when category_cap lacks categoryKey or weekly_allowance lacks amount", async () => {
    expect((await handlePostTarget(post({ kind: "category_cap", amount: 500 }), userId, deps())).status).toBe(400);
    expect((await handlePostTarget(post({ kind: "weekly_allowance" }), userId, deps())).status).toBe(400);
    expect((await handlePostTarget(post({ kind: "category_cap", categoryKey: "salary", amount: 500 }), userId, deps())).status).toBe(400);
  });

  it("DELETE /:id deletes an owned target and returns 404 for unknown/other user", async () => {
    const { id } = await (await handlePostTarget(post({ kind: "weekly_allowance", amount: 1500 }), userId, deps())).json();
    const omar = await createUser(db, { name: "Omar", language: "en", salary: 0, payDay: 1 });
    expect((await handleDeleteTarget(String(id), omar, deps())).status).toBe(404);
    expect((await handleDeleteTarget("9999", userId, deps())).status).toBe(404);
    expect((await handleDeleteTarget(String(id), userId, deps())).status).toBe(200);
    expect(await listTargets(db, userId!)).toHaveLength(0);
  });
});
