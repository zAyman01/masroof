import { expect, it } from "vitest";
import { installmentPlanTools } from "../ai/installment-plan-tools";
import type { AgentAction } from "../ai/tools";
import { getDb, migrate } from "../db/client";
import { createUser } from "../db/repo";
import { handlePostPlan } from "../routes/installments/handler";
import { executeAgentActions } from "./actions";
import { createInstallmentPlan, listDaftar } from "./installments";

it("saves the same dates and piaster amounts from manual, web and Telegram creation", async () => {
  const today = "2027-01-10";
  const now = new Date(`${today}T12:00:00Z`);
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await createUser(db, { name: "Mona", language: "en", salary: 1000000, payDay: 25 });
  const input = { name: "Phone", monthlyAmount: "1,250.50", nextDueDate: "2027-01-31", paymentsRemaining: 3 };

  const manual = await createInstallmentPlan(db, userId, today, { ...input, monthlyAmount: 125050 });
  const response = await handlePostPlan(new Request("http://localhost/api/installments", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  }), userId, { getDb: () => db, today: () => today });
  expect(response.status).toBe(201);
  const { plan: web } = await response.json() as { plan: { id: number } };

  const actions: AgentAction[] = [];
  const tool = installmentPlanTools.find((item) => item.name === "propose_installment_plan")!;
  const proposal = await tool.run({ db, userId, today, onAction: (action) => actions.push(action) }, input);
  expect(proposal).toMatchObject({ proposed: true, monthlyAmount: { amount: 125050 }, totalAmount: { amount: 375150 } });
  expect(actions).toHaveLength(1);
  await executeAgentActions(db, userId, actions, now, "telegram-parity");

  // Amounts must be representable in whole piasters on every entry path.
  await expect(createInstallmentPlan(db, userId, today, { ...input, monthlyAmount: 125050.5 })).rejects.toThrow();
  const invalid = { ...input, monthlyAmount: "1250.505" };
  const invalidWeb = await handlePostPlan(new Request("http://localhost/api/installments", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(invalid),
  }), userId, { getDb: () => db, today: () => today });
  expect(invalidWeb.status).toBe(400);
  expect(await tool.run({ db, userId, today, onAction: (action) => actions.push(action) }, invalid)).toHaveProperty("error");
  expect(actions).toHaveLength(1);

  const plans = (await listDaftar(db, userId, today)).plans;
  const telegram = plans.find((plan) => plan.id !== manual.id && plan.id !== web.id);
  expect(plans).toHaveLength(3);
  expect(telegram).toBeDefined();
  const expected = [
    { dueDate: "2027-01-31", plannedAmount: 125050 },
    { dueDate: "2027-02-28", plannedAmount: 125050 },
    { dueDate: "2027-03-31", plannedAmount: 125050 },
  ];
  for (const id of [manual.id, web.id, telegram!.id]) {
    const saved = plans.find((plan) => plan.id === id)!;
    expect(saved.monthlyAmount).toBe(125050);
    expect(saved.rows.map(({ dueDate, plannedAmount }) => ({ dueDate, plannedAmount }))).toEqual(expected);
  }
});
