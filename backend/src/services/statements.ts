import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client";
import { getCategories } from "../db/categories";
import type { Statement } from "../db/types";
import { isRealDate } from "../lib/today";
import { linkedExpenseIds } from "./debt-state";
import {
  assertChannelCanReceiveNewRecord,
  assertNonNegativeCycles,
  resolveDefaultChannel,
  runChannelLedgerTransaction,
} from "./channel-ledger";

const positive = z.number().int().positive().max(2147483647);
const money = z.number().int().nonnegative().max(2147483647);
const date = z.string().refine(isRealDate, "a real date is required");
const requestId = z.string().trim().min(1).max(100);

const billSchema = z.strictObject({
  requestId,
  amount: positive,
  dueDate: date,
  matches: z.array(z.strictObject({ rowId: positive, amount: positive })).max(600),
  recorded: money,
  debited: money,
  fresh: money,
});

const paymentSchema = z.strictObject({
  requestId,
  amount: positive,
  date,
  channelId: positive.nullable(),
  transactionId: positive.optional(),
});

type Bill = z.infer<typeof billSchema>;
type Payment = z.infer<typeof paymentSchema>;

export class StatementError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 = 409) {
    super(message);
  }
}

function findStatement(rows: Statement[], id: number) {
  const statement = rows.find((row) => row.id === id);
  if (!statement) throw new StatementError("statement not found", 404);
  return statement;
}

function countedExpense(bill: Bill) {
  return bill.matches.reduce((total, match) => total + match.amount, bill.fresh);
}

function sameBill(a: Bill, b: Bill) {
  return a.amount === b.amount && a.dueDate === b.dueDate && a.recorded === b.recorded &&
    a.debited === b.debited && a.fresh === b.fresh && a.matches.length === b.matches.length &&
    a.matches.every((row, index) => row.rowId === b.matches[index]?.rowId && row.amount === b.matches[index]?.amount);
}

async function validateBill(db: Db, userId: number, bill: Bill, others: Statement[]) {
  if (bill.debited > bill.recorded || countedExpense(bill) + bill.recorded > bill.amount) {
    throw new StatementError("the classification exceeds the bill or the recorded amount", 400);
  }
  if (!bill.matches.length) return;

  // Use raw allocations here. The budget read also includes settled statement matches.
  const [rows, payments, allocations, circles] = await Promise.all([
    db.listScheduledInstallments(userId),
    db.listInstallmentPayments(userId),
    db.listInstallmentSettlementAllocations(userId),
    db.listGameyas(userId),
  ]);
  const circleIds = new Set(circles.map((circle) => circle.planId));
  const available = new Map(rows
    .filter((row) => row.voidedAt === null && !circleIds.has(row.planId))
    .map((row) => [row.id, row.plannedAmount]));
  for (const payment of [...payments, ...allocations]) {
    if (payment.txnDeletedAt === null) {
      available.set(payment.scheduleId, (available.get(payment.scheduleId) ?? 0) - payment.amount);
    }
  }
  const reserved = new Set(others.flatMap((other) => other.matches.map((match) => match.rowId)));
  for (const match of bill.matches) {
    if (reserved.has(match.rowId)) throw new StatementError("installment already matched");
    if (match.amount > (available.get(match.rowId) ?? 0)) throw new StatementError("installment has insufficient unpaid amount");
    reserved.add(match.rowId);
  }
}

export async function listStatements(db: Db, userId: number, today: string) {
  const [statements, expenses, linked] = await Promise.all([
    db.listStatements(userId),
    db.listTxns(userId, "0000-01-01", today),
    linkedExpenseIds(db, userId),
  ]);
  const eligible = expenses
    .filter((row) => row.type === "expense" && !linked.has(row.id))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .map(({ id, amount, date, note, spendingChannelId, merchantNorm }) => ({
      id, amount, date, note, spendingChannelId: spendingChannelId ?? null, merchantNorm,
    }));
  return { statements, eligible };
}

export async function saveStatement(db: Db, userId: number, id: number | null, input: unknown) {
  const bill = billSchema.parse(input);
  await runChannelLedgerTransaction(db, userId, async (tx) => {
    const statements = await tx.listStatements(userId);
    const replay = statements.find((row) => row.requestId === bill.requestId);
    if (replay) {
      if (!sameBill(replay, bill) || (id !== null && replay.id !== id)) {
        throw new StatementError("statement request already used");
      }
      return;
    }
    if (await tx.statementRequestUsed(userId, bill.requestId)) throw new StatementError("stale statement request");
    await tx.rememberStatementRequest(userId, bill.requestId, null);
    if (id !== null && findStatement(statements, id).payment) {
      throw new StatementError("undo the payment before changing its bill");
    }
    await validateBill(tx, userId, bill, statements.filter((row) => row.id !== id));
    if (id === null) {
      await tx.insertStatement(userId, { ...bill, payment: null });
    } else {
      await tx.updateStatement(userId, { ...bill, id, payment: null });
    }
  });
}

export async function deleteStatement(db: Db, userId: number, id: number) {
  await runChannelLedgerTransaction(db, userId, async (tx) => {
    const row = (await tx.listStatements(userId)).find((item) => item.id === id);
    if (!row) return;
    if (row.payment) throw new StatementError("undo the payment before removing its bill");
    await tx.deleteStatement(userId, id);
  });
}

async function linkPayment(tx: Db, userId: number, input: Payment, id: number) {
  const expense = await tx.getTxn(userId, id);
  if (!expense || expense.type !== "expense" || expense.date !== input.date || expense.amount !== input.amount ||
      (expense.spendingChannelId ?? null) !== input.channelId || (await linkedExpenseIds(tx, userId)).has(id)) {
    throw new StatementError("select one unlinked expense covering the full statement payment");
  }
  return { transactionId: id, channelId: input.channelId, linked: true };
}

async function recordPayment(tx: Db, userId: number, bill: Statement, input: Payment) {
  const channelId = input.channelId ?? await resolveDefaultChannel(tx, userId);
  if (channelId !== null) await assertChannelCanReceiveNewRecord(tx, userId, channelId);
  const amount = countedExpense(bill);
  // A fully recorded bill only needs the channel debit, represented by the statement payment.
  if (!amount) return { transactionId: null, channelId, linked: false };

  const categories = await getCategories(tx, userId);
  const active = categories.filter(row => row.kind === "expense" && !row.archived);
  const category = active.find(row => row.key === "other") ?? active.find(row => row.nature === "variable");
  if (!category) throw new StatementError("an active expense category is required");
  const [transactionId] = await tx.insertTxns(userId, "statement:" + randomUUID(), [{
    amount,
    type: "expense",
    date: input.date,
    spendingChannelId: channelId,
    categoryId: category.id,
    merchantNorm: "card statement",
    note: "",
    source: "form",
  }]);
  if (!transactionId) throw new Error("statement expense was not saved");
  return { transactionId, channelId, linked: false };
}

export async function payStatement(db: Db, userId: number, id: number, input: unknown, today: string) {
  const payment = paymentSchema.parse(input);
  await runChannelLedgerTransaction(db, userId, async (tx) => {
    const statements = await tx.listStatements(userId);
    const bill = findStatement(statements, id);
    if (bill.payment) {
      const prior = bill.payment;
      if (prior.requestId === payment.requestId && prior.date === payment.date && bill.amount === payment.amount &&
          (payment.channelId === prior.channelId || (!prior.linked && payment.channelId === null)) &&
          (prior.linked ? prior.transactionId === payment.transactionId : payment.transactionId === undefined)) return;
      throw new StatementError("the statement is already paid");
    }
    if (await tx.statementRequestUsed(userId, payment.requestId)) {
      throw new StatementError("payment request already used");
    }
    if (payment.date > today || payment.amount !== bill.amount || countedExpense(bill) + bill.recorded !== bill.amount) {
      throw new StatementError("one actual full payment and a fully classified bill are required", 400);
    }
    await validateBill(tx, userId, bill, statements.filter((row) => row.id !== id));
    const movement = payment.transactionId === undefined
      ? await recordPayment(tx, userId, bill, payment)
      : await linkPayment(tx, userId, payment, payment.transactionId);
    await tx.rememberStatementRequest(userId, payment.requestId, movement.linked ? null : movement.transactionId);
    await tx.updateStatement(userId, {
      ...bill,
      payment: { ...movement, date: payment.date, requestId: payment.requestId },
    });
    await assertNonNegativeCycles(tx, userId, [payment.date], today);
  });
}

export async function undoStatement(db: Db, userId: number, id: number, today: string, expectedRequest: unknown) {
  await runChannelLedgerTransaction(db, userId, async (tx) => {
    const bill = findStatement(await tx.listStatements(userId), id);
    const payment = bill.payment;
    if (!payment) return;
    if (payment.requestId !== expectedRequest) throw new StatementError("statement payment changed");
    await tx.updateStatement(userId, { ...bill, payment: null });
    if (!payment.linked && payment.transactionId !== null) {
      await tx.softDeleteTxn(userId, payment.transactionId);
    }
    await assertNonNegativeCycles(tx, userId, [payment.date], today);
  });
}
