import { expect, it } from "vitest";
import { compareBudget } from "./affordability";

it("splits unequal dues on payday and floors only daily spending", () => {
  const current = { start: "2027-01-01", end: "2027-01-31", available: 500000, days: 10 };
  const next = { start: "2027-02-01", end: "2027-02-28", available: 500000, days: 28 };
  const rows = [{ dueDate: current.end, amount: 150000 }, { dueDate: next.start, amount: 550000 }];
  expect(compareBudget(current, rows, "2027-01-22")).toMatchObject({ before: 500000, after: 350000 });
  expect(compareBudget(next, rows, "2027-01-22")).toMatchObject({ after: -50000, dailyAfter: 0 });
  for (const dueDate of ["", "2027-01-20", next.start]) {
    expect(compareBudget(current, rows, "2027-01-22", { dueDate, amount: 10000 }).after).toBe(350000);
  }
  expect(compareBudget(current, rows, "2027-01-22", { dueDate: current.end, amount: 10000 }).after).toBe(340000);
});
