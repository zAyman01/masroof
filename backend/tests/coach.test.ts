import { beforeEach, describe, expect, it } from "vitest";
import { getCategories } from "../src/db/categories";
import { getDb, migrate, type Db } from "../src/db/client";
import { generateControl, generateKarim, loadLedger } from "../src/db/seed-data";
import { createUser, getFeedback, getFindingStates, insertTarget, insertTxns, listTargets, setFindingState } from "../src/db/repo";
import type { Finding } from "@masroof/domain/finding";
import { applyFindingAction, FindingNotFoundError, getFindings, hiddenSeries, seriesOf } from "../src/services/coach";
import { buildSnapshot } from "../src/services/ledger";

const TODAY = "2026-11-29"; // Karim: payDay 18, current cycle 2026-11-18..2026-12-17, 12 days elapsed
const CYCLE_START = "2026-11-18";

let db: Db;
let userId: number;

async function load(gen: typeof generateKarim, today = TODAY) {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await loadLedger(db, gen(today));
}

const types = (fs: Finding[]) => fs.map((f) => f.type);
const keyOf = async (type: string) => (await getFindings(db, userId, TODAY)).findings.find((f) => f.type === type)!.key;

describe("getFindings", () => {
  beforeEach(async () => { await load(generateKarim); });

  it("Karim: all 7 findings, ranked by impact x confidence; impact-less last in detector order", async () => {
    const r = await getFindings(db, userId, TODAY);
    expect(r.suppressed).toBe(false);
    expect(types(r.findings)).toEqual([
      "SmallPurchaseCluster", // 108_200
      "CommitmentRatio", // 48_500
      "CategoryTrend", // 45_000
      "FixedDrift", // 24_000
      "PriceIncrease", // 2_500
      "PaydayFrontLoading", // null
      "BurnRate", // null
    ]);
    expect(r.targets).toEqual([]);
  });

  it("not_helpful votes decay a type's rank", async () => {
    await applyFindingAction(db, userId, TODAY, { key: await keyOf("SmallPurchaseCluster"), action: "not_helpful" });
    expect(types((await getFindings(db, userId, TODAY)).findings).slice(0, 2)).toEqual(["SmallPurchaseCluster", "CommitmentRatio"]); // 54_100
    await applyFindingAction(db, userId, TODAY, { key: await keyOf("SmallPurchaseCluster"), action: "not_helpful" });
    expect(types((await getFindings(db, userId, TODAY)).findings).slice(0, 3)).toEqual([
      "CommitmentRatio",
      "CategoryTrend",
      "SmallPurchaseCluster", // 27_050
    ]);
    expect(await getFeedback(db, userId)).toEqual({ SmallPurchaseCluster: 2 });
  });

  it("control: no findings and not suppressed", async () => {
    await load(generateControl);
    expect(await getFindings(db, userId, TODAY)).toEqual({ suppressed: false, findings: [], targets: [] });
  });

  it("a brand-new user: suppressed, nothing else, no crash", async () => {
    db = await getDb(":memory:");
    await migrate(db);
    userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
    expect(await getFindings(db, userId, TODAY)).toEqual({ suppressed: true, findings: [], targets: [] });
  });
});

describe("dismiss and snooze", () => {
  beforeEach(async () => { await load(generateKarim); });

  it("dismiss hides the finding and stores until_cycle = current start advanced 2 cycles", async () => {
    const key = await keyOf("FixedDrift");
    const r = await applyFindingAction(db, userId, TODAY, { key, action: "dismiss" });
    expect(types(r.findings)).not.toContain("FixedDrift");
    expect(types(r.findings)).toHaveLength(6);
    expect(await getFindingStates(db, userId)).toEqual([{ findingKey: key, status: "dismissed", untilCycle: "2027-01-18" }]);
  });

  it("snooze hides the finding and stores until_cycle = current start advanced 1 cycle", async () => {
    const key = await keyOf("CategoryTrend");
    const r = await applyFindingAction(db, userId, TODAY, { key, action: "snooze" });
    expect(types(r.findings)).not.toContain("CategoryTrend");
    expect(await getFindingStates(db, userId)).toEqual([{ findingKey: key, status: "snoozed", untilCycle: "2026-12-18" }]);
  });

  it("a hidden finding reappears once the current cycle start reaches until_cycle", async () => {
    const key = await keyOf("FixedDrift");
    await setFindingState(db, userId, { findingKey: key, status: "dismissed", untilCycle: "2026-12-18" });
    expect(types((await getFindings(db, userId, TODAY)).findings)).not.toContain("FixedDrift");
    await setFindingState(db, userId, { findingKey: key, status: "dismissed", untilCycle: CYCLE_START });
    expect(types((await getFindings(db, userId, TODAY)).findings)).toContain("FixedDrift");
  });

  it("acting on a hidden or unknown key is not found", async () => {
    const key = await keyOf("FixedDrift");
    await applyFindingAction(db, userId, TODAY, { key, action: "dismiss" });
    await expect(applyFindingAction(db, userId, TODAY, { key, action: "dismiss" })).rejects.toThrow(FindingNotFoundError);
    await expect(applyFindingAction(db, userId, TODAY, { key: "FixedDrift:nope:2026-01-01", action: "snooze" })).rejects.toThrow(
      FindingNotFoundError,
    );
  });
});

describe("hiddenSeries (pure)", () => {
  it("series id drops the trailing cycle start", async () => {
    expect(seriesOf("PriceIncrease:shahid:2026-10-18")).toBe("PriceIncrease:shahid");
    expect(seriesOf("PriceIncrease:odd:name:2026-10-18")).toBe("PriceIncrease:odd:name");
  });
  it("a state hides later cycles' keys of the same series, only until its until_cycle", async () => {
    const states = [
      { findingKey: "FixedDrift:electricity:2026-10-18", status: "dismissed" as const, untilCycle: "2027-01-18" },
      { findingKey: "BurnRate:pace:2026-11-18", status: "snoozed" as const, untilCycle: "2026-12-18" },
      { findingKey: "PriceIncrease:shahid:2026-10-18", status: "accepted" as const, untilCycle: null },
    ];
    expect([...hiddenSeries(states, "2026-11-18")].sort()).toEqual([
      "BurnRate:pace",
      "FixedDrift:electricity",
      "PriceIncrease:shahid",
    ]);
    expect([...hiddenSeries(states, "2026-12-18")].sort()).toEqual(["FixedDrift:electricity", "PriceIncrease:shahid"]);
    expect([...hiddenSeries(states, "2027-01-18")].sort()).toEqual(["PriceIncrease:shahid"]);
  });
});

describe("accept", () => {
  const cat = async (key: string) => (await getCategories(db)).find((c) => c.key === key)!.id;
  beforeEach(async () => { await load(generateKarim); });

  it("writes the target and accepted state, hides the finding, reports the target", async () => {
    const key = await keyOf("CategoryTrend");
    const categoryId = await cat("eating_out");
    const r = await applyFindingAction(db, userId, TODAY, {
      key,
      action: "accept",
      target: { kind: "category_cap", categoryId, amount: 90_000 },
    });
    expect(types(r.findings)).not.toContain("CategoryTrend");
    expect(await listTargets(db, userId)).toEqual([
      { id: expect.any(Number), findingKey: key, kind: "category_cap", categoryId, amount: 90_000, fromCycle: CYCLE_START, createdOn: TODAY },
    ]);
    expect(await getFindingStates(db, userId)).toEqual([{ findingKey: key, status: "accepted", untilCycle: null }]);
    const s = await buildSnapshot(db, userId, TODAY);
    const spent = s.current.txns.filter((t) => t.type === "expense" && t.categoryId === categoryId).reduce((a, t) => a + t.amount, 0);
    expect(r.targets).toHaveLength(1);
    expect(r.targets[0].progress).toEqual({ spent, limit: 90_000, basis: "cycle" });
  });

  describe("weekly allowance progress: variable spend this cycle-aligned week, since the target was created", () => {
    const variableBetween = async (from: string, to: string, today = TODAY) =>
      (await buildSnapshot(db, userId, today))
        .current.txns.filter((t) => t.type === "expense" && t.nature === "variable" && t.date >= from && t.date <= to)
        .reduce((a, t) => a + t.amount, 0);
    const addTarget = (createdOn: string | null) =>
      insertTarget(db, userId, { findingKey: "PaydayFrontLoading:variable:x", kind: "weekly_allowance", amount: 100_000, fromCycle: CYCLE_START, createdOn });
    const progressAt = async (today: string) => (await getFindings(db, userId, today)).targets[0].progress;
    const spend = async (date: string, amount: number) =>
      insertTxns(db, userId, `t-${date}-${amount}`, [
        { date, amount, type: "expense", categoryId: await cat("eating_out"), merchantNorm: "x", note: "", source: "form" },
      ]);

    it("accepting counts only spending from the accept day on (not the cycle-to-date pace)", async () => {
      const r = await applyFindingAction(db, userId, TODAY, {
        key: await keyOf("BurnRate"),
        action: "accept",
        target: { kind: "weekly_allowance", amount: 100_000 },
      });
      expect((await listTargets(db, userId))[0].createdOn).toBe(TODAY);
      const spent = await variableBetween(TODAY, TODAY);
      expect(spent).toBeLessThan(100_000);
      expect(r.targets[0].progress).toEqual({ spent, limit: 100_000, basis: "week" });
    });

    it("excludes spending before the week start (cycle day 8 on day 12)", async () => {
      await addTarget(CYCLE_START); // created on day 1
      const spent = await variableBetween("2026-11-25", TODAY); // days 8..12
      expect(spent).toBeGreaterThan(0);
      expect(spent).toBeLessThan(await variableBetween(CYCLE_START, TODAY));
      expect(await progressAt(TODAY)).toEqual({ spent, limit: 100_000, basis: "week" });
    });

    it("excludes spending before the target was created", async () => {
      await addTarget("2026-11-27"); // day 10, inside week 2
      expect(await progressAt(TODAY)).toEqual({ spent: await variableBetween("2026-11-27", TODAY), limit: 100_000, basis: "week" });
    });

    it("rolls over to a fresh week on cycle day 15", async () => {
      await addTarget(CYCLE_START);
      await spend("2026-12-01", 7_000); // day 14, week 2
      await spend("2026-12-02", 5_000); // day 15, week 3
      expect((await progressAt("2026-12-01"))!.spent).toBe((await variableBetween("2026-11-25", TODAY)) + 7_000);
      expect(await progressAt("2026-12-02")).toEqual({ spent: 5_000, limit: 100_000, basis: "week" });
    });

    it("a target without a creation date counts the whole current week", async () => {
      await addTarget(null);
      expect((await progressAt(TODAY))!.spent).toBe(await variableBetween("2026-11-25", TODAY));
    });
  });

  it("bill_review and goal_boost have no progress", async () => {
    const a = await applyFindingAction(db, userId, TODAY, { key: await keyOf("FixedDrift"), action: "accept", target: { kind: "bill_review" } });
    expect(a.targets[0].progress).toBeNull();
    const b = await applyFindingAction(db, userId, TODAY, {
      key: await keyOf("CommitmentRatio"),
      action: "accept",
      target: { kind: "goal_boost", amount: 50_000 },
    });
    expect(b.targets.map((t) => t.progress)).toEqual([null, null]);
  });

  it("an accepted series stays hidden in the next cycle while its target keeps reporting", async () => {
    const key = await keyOf("FixedDrift");
    await applyFindingAction(db, userId, TODAY, { key, action: "accept", target: { kind: "bill_review" } });
    const states = await getFindingStates(db, userId);
    expect(hiddenSeries(states, "2027-05-18").has(seriesOf(key))).toBe(true);
  });

  it("is atomic: a failing target insert leaves no accepted state", async () => {
    const key = await keyOf("CategoryTrend");
    await expect(
      applyFindingAction(db, userId, TODAY, { key, action: "accept", target: { kind: "category_cap", categoryId: 9999, amount: 1 } }),
    ).rejects.toThrow();
    expect(await getFindingStates(db, userId)).toEqual([]);
    expect(await listTargets(db, userId)).toEqual([]);
    expect(types((await getFindings(db, userId, TODAY)).findings)).toContain("CategoryTrend");
  });

  it("accept without a target is rejected", async () => {
    await expect(applyFindingAction(db, userId, TODAY, { key: await keyOf("FixedDrift"), action: "accept" })).rejects.toThrow();
    expect(await getFindingStates(db, userId)).toEqual([]);
  });
});
