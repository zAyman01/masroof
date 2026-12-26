import { describe, expect, it } from "vitest";
import { getDb, migrate } from "../db/client";
import { createUser } from "../db/repo";
import { createGameya, saveGameyaPayout } from "../services/installments";
import { gameyaTools } from "./gameya-tools";

const today = "2027-01-10";

describe("Gameya tools", () => {
  it("rejects reused request ids with different expected payouts and cross-profile proposals", async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    const userId = await createUser(db, { name: "Mona", language: "en", salary: 1000000, payDay: 25 });
    const otherId = await createUser(db, { name: "Other", language: "en", salary: 1000000, payDay: 25 });
    const input = { name: "Circle", frequency: "monthly" as const, regularAmount: 10000,
      nextDueDate: today, remainingCount: 3, expectedGross: 50000, turnDate: null, requestId: "same" };
    const circle = await createGameya(db, userId, today, input);
    expect((await createGameya(db, userId, today, input)).id).toBe(circle.id);
    await expect(createGameya(db, userId, today, { ...input, expectedGross: 60000 })).rejects.toThrow();
    for (const [name, args] of [
      ["propose_gameya_contribution", { planId: circle.id, date: today }],
      ["propose_gameya_payout", { planId: circle.id, date: today, amount: 100 }],
      ["propose_gameya_payout_completion", { planId: circle.id, action: "accept" }],
    ] as const) {
      const tool = gameyaTools.find((item) => item.name === name)!;
      expect(await tool.run({ db, userId: otherId, today }, args)).toHaveProperty("error");
    }
    const payout = { date: today, amount: 10000, spendingChannelId: null, withheldRowId: null, withheldAmount: 0, requestId: "payout" };
    await saveGameyaPayout(db, userId, circle.id, today, payout);
    await expect(saveGameyaPayout(db, userId, circle.id, today, { ...payout, amount: 20000 })).rejects.toThrow();
    expect(await db.listGameyaPayouts(userId)).toHaveLength(1);
  });
});
