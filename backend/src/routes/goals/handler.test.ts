import { beforeEach, describe, expect, it } from "vitest";
import { getDb, migrate, type Db } from "@/db/client";
import { createUser, listGoals } from "@/db/repo";
import { generateKarim, loadLedger } from "@/db/seed-data";
import { handleDeleteGoal, handleGetGoals, handlePatchGoal, handlePostGoals, type GoalsDeps } from "./handler";

const TODAY = "2026-11-29";
let db: Db;
let userId: number | null;
const deps = (): GoalsDeps => ({ getDb: () => db, today: () => TODAY });

function post(body: unknown): Request {
  return new Request("http://localhost/api/goals", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const valid = { name: "Laptop", target: "20,000", saved: 0, deadline: "2027-05-29" };

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = null;
});

describe("/api/goals with no profile", async () => {
  it("GET and POST are 409", async () => {
    expect((await handleGetGoals(userId, deps())).status).toBe(409);
    expect((await handlePostGoals(post(valid), userId, deps())).status).toBe(409);
  });
});

describe("/api/goals for a brand-new user", () => {
  beforeEach(async () => {
    userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
  });

  it("GET lists no goals", async () => {
    const res = await handleGetGoals(userId, deps());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ goals: [] });
  });

  it("POST creates a goal whose plan is 'unknown' (no history), without crashing", async () => {
    const res = await handlePostGoals(post(valid), userId, deps());
    expect(res.status).toBe(201);
    const { goal } = await res.json();
    expect(goal).toMatchObject({ name: "Laptop", target: 2_000_000, saved: 0, deadline: "2027-05-29", monthlyContribution: 0 });
    expect(goal.plan).toMatchObject({ feasible: "unknown", required: 333_334, meanSurplus: null });
  });
});

describe("/api/goals on the Karim seed", () => {
  beforeEach(async () => {
    userId = await loadLedger(db, generateKarim(TODAY));
  });

  it("GET returns the seed goal (no deadline, so no plan) in piasters", async () => {
    const body = await (await handleGetGoals(userId, deps())).json();
    expect(body.goals).toHaveLength(1);
    expect(body.goals[0]).toMatchObject({
      name: "Emergency fund",
      target: 2_000_000,
      saved: 200_000,
      deadline: null,
      monthlyContribution: 100_000,
      plan: null,
    });
  });

  it("POST converts EGP (separators, Arabic digits) and returns a plan with options", async () => {
    const res = await handlePostGoals(
      post({ name: "  Car  ", target: "٢٠٠٬٠٠٠", saved: "1,000.50", deadline: "2027-05-29", monthlyContribution: "500" }),
      userId,
      deps(),
    );
    expect(res.status).toBe(201);
    const { id, goal } = await res.json();
    expect(goal).toMatchObject({ id, name: "Car", target: 20_000_000, saved: 100_050, monthlyContribution: 50_000 });
    expect(goal.plan.feasible).toBe(false);
    expect(goal.plan.extendToMonths === null || goal.plan.extendToMonths > 6).toBe(true);
    for (const c of goal.plan.cutFrom) {
      expect(c).toMatchObject({ categoryKey: expect.any(String), nameAr: expect.any(String), nameEn: expect.any(String) });
      expect(Number.isInteger(c.amount)).toBe(true);
    }
    expect(await listGoals(db, userId!)).toHaveLength(2);
  });

  it("POST a small goal is feasible", async () => {
    const { goal } = await (await handlePostGoals(post({ ...valid, target: 600 }), userId, deps())).json();
    expect(goal.plan).toMatchObject({ feasible: true, required: 10_000 });
  });

  it.each([
    ["empty name", { name: "  " }],
    ["long name", { name: "x".repeat(61) }],
    ["zero target", { target: 0 }],
    ["negative target", { target: -5 }],
    ["target not a number", { target: "abc" }],
    ["three decimals", { target: "10.123" }],
    ["negative saved", { saved: -1 }],
    ["saved above target", { saved: 30_000 }],
    ["missing deadline", { deadline: undefined }],
    ["bad deadline", { deadline: "2027-02-30" }],
    ["deadline today", { deadline: TODAY }],
    ["deadline in the past", { deadline: "2026-01-01" }],
    ["negative monthly", { monthlyContribution: -1 }],
    ["unknown field", { extra: 1 }],
  ])("POST rejects %s with 400", async (_n, over) => {
    const before = (await listGoals(db, userId!)).length;
    const res = await handlePostGoals(post({ ...valid, ...over }), userId, deps());
    expect(res.status).toBe(400);
    expect(await listGoals(db, userId!)).toHaveLength(before);
  });

  it("POST rejects invalid JSON with 400", async () => {
    const req = new Request("http://localhost/api/goals", { method: "POST", body: "{" });
    expect((await handlePostGoals(req, userId, deps())).status).toBe(400);
  });

  it("PATCH /:id updates an owned goal and returns refreshed plan", async () => {
    const created = await (await handlePostGoals(post(valid), userId, deps())).json();
    const res = await handlePatchGoal(
      new Request(`http://localhost/api/goals/${created.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ saved: "5,000", target: "25,000" }),
      }),
      String(created.id),
      userId,
      deps(),
    );
    expect(res.status).toBe(200);
    const { goal } = await res.json();
    expect(goal).toMatchObject({ id: created.id, name: "Laptop", target: 2_500_000, saved: 500_000 });
  });

  it("PATCH /:id rejects unknown id with 404 and saved > target with 400", async () => {
    const created = await (await handlePostGoals(post(valid), userId, deps())).json();
    const r404 = await handlePatchGoal(
      new Request("http://localhost/api/goals/9999", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ saved: 100 }),
      }),
      "9999",
      userId,
      deps(),
    );
    expect(r404.status).toBe(404);

    const r400 = await handlePatchGoal(
      new Request(`http://localhost/api/goals/${created.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ saved: 999999 }),
      }),
      String(created.id),
      userId,
      deps(),
    );
    expect(r400.status).toBe(400);
  });

  it("DELETE /:id deletes an owned goal and returns 404 for unknown/other user", async () => {
    const created = await (await handlePostGoals(post(valid), userId, deps())).json();
    const omar = await createUser(db, { name: "Omar", language: "en", salary: 0, payDay: 1 });
    expect((await handleDeleteGoal(String(created.id), omar, deps())).status).toBe(404);
    expect((await handleDeleteGoal("9999", userId, deps())).status).toBe(404);
    expect((await handleDeleteGoal(String(created.id), userId, deps())).status).toBe(200);
    expect((await listGoals(db, userId!)).some((g) => g.id === created.id)).toBe(false);
  });
});
