import { z } from "zod";
import { foldText } from "@masroof/domain/text";
import { unpaidPortion } from "@masroof/domain/installments";
import { listDebts } from "../services/debts";
import { listDaftar } from "../services/installments";
import type { AgentTool, ToolContext, ToolResult } from "./tools";

const LIMIT = 20;

function key(index: number): string {
  let result = "";
  do {
    result = String.fromCharCode(97 + index % 26) + result;
    index = Math.floor(index / 26) - 1;
  } while (index >= 0);
  return result;
}

function keyed<T>(items: T[]): Record<string, T> {
  return Object.fromEntries(items.slice(0, LIMIT).map((item, i) => [key(i), item]));
}

function tool<S extends z.ZodType>(
  name: string,
  description: string,
  schema: S,
  properties: Record<string, unknown>,
  run: (ctx: ToolContext, args: z.infer<S>) => Promise<ToolResult>,
  required: string[] = [],
): AgentTool {
  return {
    name, description, schema,
    parameters: { type: "object", properties, ...(required.length ? { required } : {}) },
    async run(ctx, args) {
      const parsed = schema.safeParse(args ?? {});
      if (!parsed.success) return { error: `Invalid arguments for ${name}.`, evidenceIds: [] };
      return run(ctx, parsed.data);
    },
  };
}

const selector = z.strictObject({
  kind: z.enum(["debt", "installment", "gameya"]),
  id: z.number().int().positive().optional(),
  name: z.string().trim().min(1).max(100).optional(),
  rowOffset: z.number().int().min(0).max(10000).optional(),
  paymentOffset: z.number().int().min(0).max(10000).optional(),
});

function due(value: { dueDate: string; amount: number } | null | undefined) {
  return value ? { dueDate: value.dueDate, amount: value.amount } : null;
}

export const daftarTools: readonly AgentTool[] = [
  tool("list_daftar", "Read current personal debts, installment plans and Game'ya contributions, their balances and next dues. Use record ids with get_daftar_schedule for details. Amounts are in piasters. Records are limited to twenty per kind; use offset to page each kind.", z.strictObject({ offset: z.number().int().min(0).max(10000).optional() }), { offset: { type: "integer", description: "Skip this many records in each kind." } }, async (ctx, { offset = 0 }) => {
    const [debts, plans] = await Promise.all([
      listDebts(ctx.db, ctx.userId, ctx.today),
      listDaftar(ctx.db, ctx.userId, ctx.today),
    ]);
    const installments = plans.plans.filter((plan) => !plan.gameya);
    const circles = plans.plans.filter((plan) => !!plan.gameya);
    return {
      debts: { count: debts.debts.length, total: debts.totalOwed, paid: { total: debts.paidThisCycle }, reserved: { total: debts.reservedThisCycle }, nextDue: debts.nextDue ? { ...due(debts.nextDue), name: debts.nextDue.debtName } : null, records: keyed(debts.debts.slice(offset).map((debt) => ({
        id: debt.id, name: debt.name, remaining: { amount: debt.remainingAmount }, paid: { amount: debt.paidAmount }, settled: debt.settled, nextDue: due(debt.schedule?.nextDue),
      }))) },
      installments: { count: installments.length, records: keyed(installments.slice(offset).map(planSummary)) },
      gameyas: { count: circles.length, records: keyed(circles.slice(offset).map(planSummary)) },
      planAndGameyaReserved: { total: plans.reservedThisCycle },
      planAndGameyaPaid: { total: plans.paidThisCycle },
      evidenceIds: [],
    };
  }),
  tool("get_daftar_schedule", "Read one personal debt, installment plan or Game'ya schedule and its recorded repayments. Supply an id from list_daftar or an exact name. Duplicate names require clarification. Do not guess an id.", selector, {
    kind: { type: "string", enum: ["debt", "installment", "gameya"] },
    id: { type: "integer", description: "Record id from list_daftar." },
    name: { type: "string", description: "Exact record name if id is unknown." },
    rowOffset: { type: "integer", description: "Skip this many schedule rows, unpaid first, then date." },
    paymentOffset: { type: "integer", description: "Skip this many recorded payments, newest first." },
  }, async (ctx, args) => {
    if ((args.id === undefined) === (args.name === undefined)) return { error: "Supply exactly one record id or name.", evidenceIds: [] };
    const records = args.kind === "debt"
      ? (await listDebts(ctx.db, ctx.userId, ctx.today)).debts
      : (await listDaftar(ctx.db, ctx.userId, ctx.today)).plans.filter((plan) => args.kind === "gameya" ? !!plan.gameya : !plan.gameya);
    const name = args.name === undefined ? undefined : foldText(args.name);
    const matches = records.filter((record) => args.id !== undefined ? record.id === args.id : foldText(record.name) === name);
    if (!matches.length) return { error: "Record not found or unavailable. List Daftar to see available records.", evidenceIds: [] };
    if (matches.length > 1) return { error: "Several records have that name. Ask the user to choose.", matches: keyed(matches.map((record) => ({ id: record.id, name: record.name }))), evidenceIds: [] };
    const record = matches[0];
    if (!record) return { error: "Record unavailable.", evidenceIds: [] };
    if ("remainingAmount" in record && "schedule" in record) {
      return {
        kind: "debt", id: record.id, name: record.name, remaining: { amount: record.remainingAmount }, paid: { amount: record.paidAmount },
        repayByDate: record.repayByDate, flexible: record.schedule?.flexible ?? true,
        nextDue: due(record.schedule?.nextDue),
        rows: keyed([...(record.schedule?.rows ?? [])].sort((a, b) => Number(b.unpaidAmount > 0 && !b.waived) - Number(a.unpaidAmount > 0 && !a.waived) || a.dueDate.localeCompare(b.dueDate)).slice(args.rowOffset ?? 0).map((row) => ({ dueDate: row.dueDate, amount: row.unpaidAmount, planned: { amount: row.plannedAmount }, paid: { amount: row.paidAmount }, status: row.status }))),
        rowCount: record.schedule?.rows.length ?? 0,
        repayments: keyed(record.repayments.slice(args.paymentOffset ?? 0).map((p) => ({ date: p.date, amount: p.amount, transactionId: p.transactionId }))),
        repaymentCount: record.repayments.length, evidenceIds: record.repayments.slice(args.paymentOffset ?? 0, (args.paymentOffset ?? 0) + LIMIT).map((p) => p.transactionId),
      };
    }
    if (!("rows" in record)) return { error: "Schedule unavailable.", evidenceIds: [] };
    const payments = [...record.payments, ...record.settlements].sort((a, b) => b.date.localeCompare(a.date)).slice(args.paymentOffset ?? 0, (args.paymentOffset ?? 0) + LIMIT);
    return {
      kind: args.kind, ...planSummary(record),
      ...(record.gameya ? { gameya: { received: record.gameya.received, turnDate: record.gameya.turnDate, expected: record.gameya.expectedGross === null ? null : { amount: record.gameya.expectedGross }, grossReceived: { amount: record.gameya.grossReceived }, payouts: keyed(record.gameya.payouts.map((p) => ({ date: p.date, amount: p.amount }))) } } : {}),
      rows: keyed([...record.rows].sort((a, b) => Number(!b.voided && b.paidAmount < b.plannedAmount) - Number(!a.voided && a.paidAmount < a.plannedAmount) || a.dueDate.localeCompare(b.dueDate)).slice(args.rowOffset ?? 0).map((row) => ({ id: row.id, dueDate: row.dueDate, amount: row.voided ? 0 : unpaidPortion(row.plannedAmount, row.paidAmount), planned: { amount: row.plannedAmount }, paid: { amount: row.paidAmount }, status: row.status, voided: row.voided }))),
      rowCount: record.rows.length,
      payments: keyed(payments.map((p) => ({ date: p.date, amount: p.amount, transactionId: p.transactionId }))),
      paymentCount: record.payments.length + record.settlements.length,
      evidenceIds: payments.map((p) => p.transactionId),
    };
  }, ["kind"]),
];

function planSummary(plan: Awaited<ReturnType<typeof listDaftar>>["plans"][number]) {
  return { id: plan.id, name: plan.name, remaining: { amount: plan.remainingAmount }, paid: { amount: plan.paidAmount }, nextDue: due(plan.nextDue), cancelled: plan.cancelled, completed: plan.completed };
}
