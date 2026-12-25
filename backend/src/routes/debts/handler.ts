import { z } from "zod";
import { getDb, type Db } from "@/db/client";
import { isRealDate, resolveToday, todayCairo } from "@/lib/today";
import { toPiasters } from "@masroof/domain/money";
import {
  createPersonalDebt,
  DebtConflictError,
  DebtNotFoundError,
  DebtValidationError,
  listDebts,
  listLinkableDebtExpenses,
  linkDebtExpense,
  payPersonalDebt,
  previewDebtRepayment,
  undoDebtRepayment,
  unlinkDebtRepayment,
  updatePersonalDebt,
  type LinkableCursor,
} from "@/services/debts";
import { schedulePersonalDebt, waivePersonalDebtDates } from "@/services/debt-schedule";
import {
  deleteDebtReceipt,
  editDebtReceipt,
  recordDebtReceipt,
  listDebtDeposits,
  linkDebtDeposit,
  convertDebtReceipt,
  restoreDebtReceipt,
} from "@/services/debt-receipts";
import { isChannelLedgerConflict } from "@/services/channel-ledger";
import { channelConflictResponse } from "@/routes/channel-conflict";

export type DebtsDeps = { getDb: () => Db | Promise<Db>; today: () => string };

export const defaultDeps: DebtsDeps = { getDb: () => getDb(), today: () => todayCairo() };

/** EGP as a number or string ("1,250.50", "١٢٥٠") -> piasters. */
const egp = z.union([z.number(), z.string()]).transform((value, ctx) => {
  try {
    return toPiasters(value);
  } catch {
    ctx.addIssue({ code: "custom", message: "invalid EGP amount" });
    return z.NEVER;
  }
});

const positiveEgp = egp.refine((piasters) => piasters > 0, "amount must be positive");
const date = z.string().refine(isRealDate, "date must be a real YYYY-MM-DD date");

/** A new debt: the person it is owed to, the amount it was owed for and an optional note. */
const createSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  originalAmount: positiveEgp,
  notes: z.string().trim().max(500).nullable().optional(),
  /** The optional informational "Repay by" date. It never reserves money. */
  repayByDate: date.nullable().optional(),
});

/** A correction of a debt's own facts: any of its name, amount, note and "Repay by" date. */
const patchSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(60).optional(),
    originalAmount: positiveEgp.optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    repayByDate: date.nullable().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), "no field to change");

/** What a repayment would do: its amount, its date and the category it carries. */
const previewSchema = z.strictObject({
  amount: positiveEgp.optional(),
  date,
  categoryId: z.number().int().positive().optional(),
});

/** The repayment itself: the amount, the date, the category, the channel and the batch. */
const paySchema = z.strictObject({
  amount: positiveEgp,
  date,
  categoryId: z.number().int().positive(),
  spendingChannelId: z.number().int().positive().nullable().optional(),
  batchId: z.string().min(1).max(100),
});

/** Linking an expense the user already recorded: the expense itself. */
const linkSchema = z.strictObject({
  transactionId: z.number().int().positive(),
});

/** One dated due of a schedule: the day it falls on and what it is for. */
const dueSchema = z.strictObject({
  dueDate: date,
  plannedAmount: positiveEgp,
});

/** The schedule the user reviewed: the dated dues, their total and the finish line. */
const scheduleSchema = z.strictObject({
  schedule: z.array(dueSchema).min(1).max(600),
  total: positiveEgp,
  finishDate: date,
});

/** The dates the lender waived. */
const waiveSchema = z.strictObject({
  rowIds: z.array(z.number().int().positive()).min(1).max(600),
});

const depositSchema = z.strictObject({
  transactionId: z.number().int().positive().max(2147483647),
  requestId: z.string().trim().min(1).max(100),
});

export async function handleDeposits(userId: number | null, deps: DebtsDeps = defaultDeps): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  try {
    return Response.json({ deposits: await listDebtDeposits(await deps.getDb(), userId, deps.today()) });
  } catch (e) {
    return failure(e, "read");
  }
}

export async function handleLinkDeposit(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const parsed = depositSchema.safeParse(await jsonBody(req));
  if (!parsed.success) return error(400, "invalid deposit link");
  try {
    const result = await linkDebtDeposit(await deps.getDb(), userId, id, parsed.data, deps.today());
    return Response.json({ receipt: result.receipt }, { status: result.replayed ? 200 : 201 });
  } catch (e) {
    return failure(e, "link");
  }
}

export async function handleConvertReceipt(
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    return Response.json({ id: await convertDebtReceipt(await deps.getDb(), userId, id, deps.today()) });
  } catch (e) {
    return failure(e, "convert");
  }
}

/** A borrowed-money receipt: the actual cash received, its date, channel, note and request. */
const receiptSchema = z.strictObject({
  amount: positiveEgp,
  date,
  spendingChannelId: z.number().int().positive().nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  requestId: z.string().min(1).max(100),
});

/** A correction of a receipt: any of its amount, date, channel and note. */
const receiptPatchSchema = z.strictObject({
  amount: positiveEgp.optional(),
  date: date.optional(),
  spendingChannelId: z.number().int().positive().nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

function failure(e: unknown, what: string): Response {
  if (e instanceof DebtValidationError) return error(400, e.message);
  if (e instanceof DebtConflictError) return error(409, e.message);
  if (e instanceof DebtNotFoundError) return error(404, "not found");
  if (isChannelLedgerConflict(e)) return channelConflictResponse(e);
  console.error(`debts ${what} failed`, e instanceof Error ? e.name : typeof e);
  return error(500, `could not ${what} the debt`);
}

function parseId(raw: string): number | null {
  return /^\d{1,15}$/.test(raw) ? Number(raw) : null;
}

/** An optional id in a query string: absent is fine, a broken one is not. */
function optionalId(raw: string | null): number | null | undefined {
  if (raw === null || raw === "") return undefined;
  return parseId(raw);
}

/** The page cursor: `<date>|<id>`, the rows older than that one. */
function parseCursor(raw: string | null): LinkableCursor | null {
  if (!raw) return null;
  const separator = raw.indexOf("|");
  if (separator <= 0) return null;
  const date = raw.slice(0, separator);
  const id = Number(raw.slice(separator + 1));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return { date, id };
}

async function jsonBody(req: Request): Promise<unknown | null> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

/**
 * GET /api/debts?today=YYYY-MM-DD -> the debts: what they were owed for, what was repaid and what
 * is left.
 */
export async function handleGetDebts(req: Request, userId: number | null, deps: DebtsDeps = defaultDeps): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const today = resolveToday(new URL(req.url).searchParams.get("today") ?? undefined);
  if (today === null) return error(400, "today must be YYYY-MM-DD");
  try {
    return Response.json(await listDebts(await deps.getDb(), userId, today));
  } catch (e) {
    return failure(e, "read");
  }
}

/**
 * POST /api/debts `{ name, originalAmount (EGP), notes? }` -> 201 `{ debt }`.
 *
 * Creating a debt records no funds: no expense, no income and no channel movement.
 */
export async function handlePostDebt(req: Request, userId: number | null, deps: DebtsDeps = defaultDeps): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid debt body");
  try {
    const debt = await createPersonalDebt(await deps.getDb(), userId, parsed.data);
    return Response.json({ debt }, { status: 201 });
  } catch (e) {
    return failure(e, "save");
  }
}

/**
 * PATCH /api/debts/:id `{ name?, originalAmount?, notes?, repayByDate? }` -> `{ debt }`.
 *
 * Changes the debt's own facts. `repayByDate: null` clears the reminder date; a date that has
 * already passed is accepted. The deadline stays informational and never reserves money.
 */
export async function handlePatchDebt(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid debt body");
  const db = await deps.getDb();
  try {
    await updatePersonalDebt(db, userId, id, parsed.data, deps.today());
    return Response.json(await debtView(db, userId, id, deps.today()));
  } catch (e) {
    return failure(e, "save");
  }
}

/**
 * POST /api/debts/:id/preview `{ amount?, date, categoryId? }` -> what the repayment would do:
 * what the debt still owes before and after, the Pay Cycle it counts in and Safe-to-Spend.
 */
export async function handlePreviewRepayment(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = previewSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid preview body");
  try {
    return Response.json(await previewDebtRepayment(await deps.getDb(), userId, id, parsed.data, deps.today()));
  } catch (e) {
    return failure(e, "preview");
  }
}

/**
 * POST /api/debts/:id/repayments `{ amount (EGP), date, categoryId, spendingChannelId?, batchId }`
 * -> `{ repayment }`. Saves one Ledger expense and debits the channel once, atomically.
 * A replayed `batchId` returns the first call's repayment.
 */
export async function handlePayDebt(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = paySchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid repayment body");
  try {
    const repayment = await payPersonalDebt(await deps.getDb(), userId, id, parsed.data, deps.today());
    return Response.json({ repayment });
  } catch (e) {
    return failure(e, "save");
  }
}

/**
 * GET /api/debts/:id/linkable?search&categoryId&channelId
 * -> the expenses the user can repay the debt with, with what each one is.
 */
export async function handleGetLinkable(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const params = new URL(req.url).searchParams;
  const categoryId = optionalId(params.get("categoryId"));
  if (categoryId === null) return error(400, "invalid id");
  const channelRaw = params.get("channelId");
  let channelId: number | "unassigned" | undefined;
  if (channelRaw === "unassigned") channelId = "unassigned";
  else if (channelRaw !== null && channelRaw !== "") {
    const parsed = parseId(channelRaw);
    if (parsed === null) return error(400, "invalid id");
    channelId = parsed;
  }
  const search = params.get("search") ?? undefined;
  const cursor = parseCursor(params.get("cursor"));
  try {
    const view = await listLinkableDebtExpenses(await deps.getDb(), userId, id, {
      categoryId,
      channelId,
      search,
      cursor: cursor ?? undefined,
    }, deps.today());
    return Response.json(view);
  } catch (e) {
    return failure(e, "read");
  }
}

/**
 * POST /api/debts/:id/link `{ transactionId }` -> `{ repayment }`.
 * Links a Ledger expense the user already recorded to the debt, in full. The expense keeps its
 * fields and its channel is not charged again.
 */
export async function handleLinkExpense(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = linkSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid link body");
  try {
    const repayment = await linkDebtExpense(await deps.getDb(), userId, id, parsed.data, deps.today());
    return Response.json({ repayment });
  } catch (e) {
    return failure(e, "link");
  }
}

/**
 * POST /api/debts/repayments/:repaymentId/undo -> immediate Undo: removes the link, and reverses
 * the expense when the debt created it.
 */
export async function handleUndoRepayment(
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    const ok = await undoDebtRepayment(await deps.getDb(), userId, id, deps.today());
    if (!ok) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    return failure(e, "undo");
  }
}

/**
 * POST /api/debts/repayments/:repaymentId/unlink -> removes the link and keeps the expense:
 * it goes back to being ordinary spending.
 */
export async function handleUnlinkRepayment(
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    const ok = await unlinkDebtRepayment(await deps.getDb(), userId, id);
    if (!ok) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    return failure(e, "unlink");
  }
}

/**
 * POST /api/debts/:id/schedule `{ schedule: [{ dueDate, plannedAmount (EGP) }], total (EGP),
 * finishDate }` -> `{ debt }`.
 *
 * The same debt gets the dated dues for exactly what it still owes. No debt, expense or channel
 * movement is written: only the agreement and its dates.
 */
export async function handleScheduleDebt(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = scheduleSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid schedule body");
  const db = await deps.getDb();
  try {
    await schedulePersonalDebt(db, userId, id, parsed.data, deps.today());
    return Response.json(await debtView(db, userId, id, deps.today()));
  } catch (e) {
    return failure(e, "schedule");
  }
}

/**
 * POST /api/debts/:id/schedule/waive `{ rowIds }` -> `{ debt }`.
 *
 * The lender waived the dates the user picked: they stop reserving, and the debt and its
 * payments stay exactly as they were.
 */
export async function handleWaiveDebtDates(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = waiveSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid waiver body");
  const db = await deps.getDb();
  try {
    await waivePersonalDebtDates(db, userId, id, parsed.data.rowIds, deps.today());
    return Response.json(await debtView(db, userId, id, deps.today()));
  } catch (e) {
    return failure(e, "waive");
  }
}

/**
 * POST /api/debts/:id/receipts `{ amount (EGP), date, spendingChannelId?, note?, requestId }`
 * -> `{ receipt }`.
 *
 * Records the money actually received for the debt as a distinct channel inflow: not income, not
 * an expense, and no change to the debt or its repayments. A replayed `requestId` returns the
 * first call's receipt.
 */
export async function handleRecordReceipt(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = receiptSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid receipt body");
  try {
    const result = await recordDebtReceipt(await deps.getDb(), userId, id, parsed.data, deps.today());
    return Response.json({ receipt: result.receipt }, { status: result.replayed ? 200 : 201 });
  } catch (e) {
    return failure(e, "save");
  }
}

/**
 * PATCH /api/debts/receipts/:receiptId `{ amount?, date?, spendingChannelId?, note? }`
 * -> `{ receipt }`. Both Pay Cycles replay; a change that would leave a channel short is refused.
 */
export async function handleEditReceipt(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = receiptPatchSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid receipt body");
  try {
    const receipt = await editDebtReceipt(await deps.getDb(), userId, id, parsed.data, deps.today());
    return Response.json({ receipt });
  } catch (e) {
    return failure(e, "save");
  }
}

/**
 * POST /api/debts/receipts/:receiptId/delete -> `{ id }`.
 *
 * Soft-deletes the receipt: the channel loses the inflow, and it is refused when the money was
 * already spent.
 */
export async function handleDeleteReceipt(
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    const ok = await deleteDebtReceipt(await deps.getDb(), userId, id, deps.today());
    if (!ok) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    return failure(e, "delete");
  }
}

/** POST /api/debts/receipts/:receiptId/restore -> `{ id }`. The receipt counts again. */
export async function handleRestoreReceipt(
  rawId: string,
  userId: number | null,
  deps: DebtsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    const ok = await restoreDebtReceipt(await deps.getDb(), userId, id, deps.today());
    if (!ok) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    return failure(e, "restore");
  }
}

/** The one debt, as the Daftar shows it. */
async function debtView(db: Db, userId: number, debtId: number, today: string): Promise<{ debt: unknown }> {
  const debts = await listDebts(db, userId, today);
  const debt = debts.debts.find((candidate) => candidate.id === debtId);
  if (!debt) throw new DebtNotFoundError();
  return { debt };
}
