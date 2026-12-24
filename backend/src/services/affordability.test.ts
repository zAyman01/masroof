import { expect, it } from "vitest";
import { getDb, migrate } from "../db/client";
import { getCategories } from "../db/categories";
import { createUser, listTxns } from "../db/repo";
import { createInstallmentPlan } from "./installments";
import { affordability } from "./affordability";

it("does not carry the last due into the estimate or persist simulated salaries", async () => {
  const db = await getDb(":memory:");
  await migrate(db);
  const userId = await createUser(db, { name: "Mona", language: "ar", salary: 500000, payDay: 25 });
  const categoryId = (await getCategories(db, userId)).find(c => c.key === "shopping")!.id;
  await createInstallmentPlan(db, userId, "2027-01-10", {
    name: "Phone", categoryId, monthlyAmount: 150000, nextDueDate: "2027-01-24", paymentsRemaining: 1,
  });
  const read = () => listTxns(db, userId, "2026-12-25", "2027-02-24");
  const before = await read();
  const preview = await affordability(db, userId, "2027-01-10");
  expect(preview.current.available).toBe(350000);
  expect(preview.next).toMatchObject({ start: "2027-01-25", available: 500000 });
  expect(await read()).toEqual(before);

  const salary = (await getCategories(db, userId)).find(c => c.key === "salary")!;
  await db.insertTxns(userId, "recorded", [{
    type: "income", categoryId: salary.id, amount: 460000, date: "2027-01-25",
    source: "form", note: "", merchantNorm: "payroll",
  }]);
  const revised = await affordability(db, userId, "2027-01-10");
  expect(revised.next.available).toBe(460000);
  expect(revised.assumedSalary).toBe(0);
});
