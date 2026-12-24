import { z } from "zod";
import { getDb, type Db } from "@/db/client";
import { isRealDate, resolveToday, todayCairo } from "@/lib/today";
import { toPiasters } from "@masroof/domain/money";
import {
  cancelInstallmentPlan,
  createInstallmentPlan,
  createGameya,
  saveGameyaPayout,
  deleteInstallmentPlan,
  InstallmentConflictError,
  InstallmentNotFoundError,
  InstallmentValidationError,
  listDaftar,
  listLinkableExpenses,
  linkInstallmentExpense,
  payInstallment,
  previewInstallmentCancellation,
  previewInstallmentPayment,
  previewInstallmentRestore,
  previewInstallmentSettlement,
  restoreInstallmentPlan,
  settleInstallmentPlan,
  undoInstallmentPayment,
  undoInstallmentSettlement,
  unlinkInstallmentPayment,
  unlinkInstallmentSettlement,
  updateInstallmentPlan,
  type LinkableCursor,
} from "@/services/installments";
import { isChannelLedgerConflict } from "@/services/channel-ledger";
import { channelConflictResponse } from "@/routes/channel-conflict";
import { moveFixedItemToInstallments, previewFixedItemMove } from "@/services/fixed-item-move";

export type InstallmentsDeps = { getDb: () => Db | Promise<Db>; today: () => string };

export const defaultDeps: InstallmentsDeps = { getDb: () => getDb(), today: () => todayCairo() };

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

const requestKey = z.string().trim().min(1).max(100);
const gameyaSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  categoryId: z.number().int().positive().optional(),
  frequency: z.enum(["monthly", "weekly"]),
  regularAmount: positiveEgp,
  nextDueDate: date,
  remainingCount: z.number().int().min(1).max(600),
  expectedGross: positiveEgp.nullish().default(null),
  turnDate: date.nullish().default(null),
  requestId: requestKey,
});
const payoutSchema = z.strictObject({
  date,
  amount: positiveEgp,
  requestId: requestKey,
  spendingChannelId: z.number().int().positive().nullish().default(null),
  withheldRowId: z.number().int().positive().nullish().default(null),
  withheldAmount: positiveEgp.optional().default(0),
});
const completionSchema = z.union([
  z.strictObject({ action: z.enum(["accept", "complete"]) }),
  z.strictObject({ action: z.literal("correct"), expectedGross: positiveEgp }),
]);

export async function handleGameya(req: Request, userId: number | null, deps: InstallmentsDeps, rawId?: string) {
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  try {
    if (rawId === undefined) {
      const parsed = gameyaSchema.safeParse(body);
      if (!parsed.success) return error(400, "invalid contribution schedule");
      const plan = await createGameya(await deps.getDb(), userId, deps.today(), parsed.data);
      return Response.json({ plan }, { status: 201 });
    }
    const planId = parseId(rawId);
    if (!planId) return error(400, "invalid plan");
    const schema = new URL(req.url).pathname.endsWith("/payout-completion") ? completionSchema : payoutSchema;
    const parsed = schema.safeParse(body);
    if (!parsed.success) return error(400, "invalid payout");
    const plan = await saveGameyaPayout(await deps.getDb(), userId, planId, deps.today(), parsed.data);
    return Response.json({ plan });
  } catch (e) {
    return failure(e, "save");
  }
}

const createSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  categoryId: z.number().int().positive().optional(),
  monthlyAmount: positiveEgp,
  nextDueDate: date,
  paymentsRemaining: z.number().int().min(1).max(600).optional(),
  schedule: z.array(z.strictObject({ dueDate: date, plannedAmount: positiveEgp })).min(1).max(600).optional(),
  provider: z.string().trim().max(120).nullable().optional(),
  purchaseDate: date.nullable().optional(),
  cashPrice: egp.nullable().optional(),
  financedAmount: egp.nullable().optional(),
  downPaymentAmount: egp.nullable().optional(),
  downPaymentDate: date.nullable().optional(),
  priorCount: z.number().int().min(0).nullable().optional(),
  priorAmount: egp.nullable().optional(),
  priorLastPaidDate: date.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

/** A forward edit: the facts the user changed and the new terms of the unpaid payments. */
const updateSchema = z.strictObject({
  name: z.string().trim().min(1).max(60).optional(),
  categoryId: z.number().int().positive().optional(),
  monthlyAmount: positiveEgp.optional(),
  anchorDay: z.number().int().min(1).max(31).optional(),
  provider: z.string().trim().max(120).nullable().optional(),
  purchaseDate: date.nullable().optional(),
  cashPrice: egp.nullable().optional(),
  financedAmount: egp.nullable().optional(),
  downPaymentAmount: egp.nullable().optional(),
  downPaymentDate: date.nullable().optional(),
  priorCount: z.number().int().min(0).nullable().optional(),
  priorAmount: egp.nullable().optional(),
  priorLastPaidDate: date.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  schedule: z
    .array(z.strictObject({ id: z.number().int().positive().optional(), dueDate: date, plannedAmount: positiveEgp }))
    .min(1)
    .max(600)
    .optional(),
  paidRowIds: z.array(z.number().int().positive()).max(600).optional(),
});

const previewSchema = z.strictObject({
  rowId: z.number().int().positive().optional(),
  amount: positiveEgp.optional(),
  date,
  categoryId: z.number().int().positive().optional(),
});

const paySchema = previewSchema.extend({
  amount: positiveEgp,
  spendingChannelId: z.number().int().positive().nullable().optional(),
  batchId: z.string().min(1).max(100),
});

/** Linking an expense the user already recorded: the row it settles and the expense itself. */
const linkSchema = z.strictObject({
  rowId: z.number().int().positive(),
  transactionId: z.number().int().positive(),
});

/** Paying a plan off: the date and the category of the one expense the payoff makes. */
const settlePreviewSchema = z.strictObject({
  date,
  categoryId: z.number().int().positive().optional(),
});

/** The payoff itself: the locked amount, the date, the category, the channel and the batch. */
const settleSchema = z.strictObject({
  amount: positiveEgp,
  date,
  categoryId: z.number().int().positive().optional(),
  spendingChannelId: z.number().int().positive().nullable().optional(),
  batchId: z.string().min(1).max(100),
});

/** Cancelling a plan: an optional reason. */
const cancelSchema = z.strictObject({
  reason: z.string().trim().max(300).nullable().optional(),
});

/**
 * Moving one Fixed Cost into an installment plan: the plan's terms and how the current-cycle due
 * is settled.
 *
 * The payment is the user's explicit choice: the expense they already recorded, or the payment
 * they made and never recorded. Without it the due stays unpaid and keeps its scheduled date.
 */
const moveSchema = z.strictObject({
  name: z.string().trim().min(1).max(60).optional(),
  categoryId: z.number().int().positive().optional(),
  monthlyAmount: positiveEgp.optional(),
  nextDueDate: date,
  paymentsRemaining: z.number().int().min(1).max(600),
  priorCount: z.number().int().min(0).nullable().optional(),
  priorAmount: egp.nullable().optional(),
  priorLastPaidDate: date.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  payment: z
    .union([
      z.strictObject({ mode: z.literal("link"), transactionId: z.number().int().positive() }),
      z.strictObject({
        mode: z.literal("record"),
        amount: positiveEgp,
        date,
        spendingChannelId: z.number().int().positive().nullable().optional(),
      }),
    ])
    .nullable()
    .optional(),
  /** The key that makes a retried move safe. */
  requestId: z.string().min(1).max(100).optional(),
  /** The cost's facts as the user saw them: a cost that changed is a stale request. */
  expected: z
    .strictObject({
      name: z.string().min(1).max(60).optional(),
      categoryId: z.number().int().positive().optional(),
      expectedAmount: positiveEgp.optional(),
    })
    .nullable()
    .optional(),
});

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

function failure(e: unknown, what: string): Response {
  if (e instanceof InstallmentValidationError) return error(400, e.message);
  if (e instanceof InstallmentConflictError) return error(409, e.message);
  if (e instanceof InstallmentNotFoundError) return error(404, "not found");
  if (isChannelLedgerConflict(e)) return channelConflictResponse(e);
  console.error(`installments ${what} failed`, e instanceof Error ? e.name : typeof e);
  return error(500, `could not ${what} installments`);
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

/** GET /api/installments?today=YYYY-MM-DD -> the Daftar: plans, progress, and this cycle's reserve. */
export async function handleGetDaftar(req: Request, userId: number | null, deps: InstallmentsDeps = defaultDeps): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const today = resolveToday(new URL(req.url).searchParams.get("today") ?? undefined);
  if (today === null) return error(400, "today must be YYYY-MM-DD");
  try {
    return Response.json(await listDaftar(await deps.getDb(), userId, today));
  } catch (e) {
    return failure(e, "read");
  }
}

/**
 * POST /api/installments `{ name, categoryId, monthlyAmount (EGP), nextDueDate, paymentsRemaining }`
 * -> 201 `{ plan }`. Generates one dated row per remaining payment; creates no expenses.
 */
export async function handlePostPlan(req: Request, userId: number | null, deps: InstallmentsDeps = defaultDeps): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid installment plan body");
  try {
    const plan = await createInstallmentPlan(await deps.getDb(), userId, deps.today(), parsed.data);
    return Response.json({ plan }, { status: 201 });
  } catch (e) {
    return failure(e, "save");
  }
}

/**
 * PATCH /api/installments/:id `{ name?, categoryId?, monthlyAmount?, optional facts, schedule? }`
 * -> `{ plan }`. A forward edit: only the unpaid payments follow the new schedule, and the
 * payments already made keep their rows, their links and their categories.
 */
export async function handleUpdatePlan(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid installment plan body");
  try {
    const plan = await updateInstallmentPlan(await deps.getDb(), userId, id, parsed.data, deps.today());
    return Response.json({ plan });
  } catch (e) {
    return failure(e, "save");
  }
}

/** POST /api/installments/:id/preview `{ rowId?, amount?, date, categoryId? }` -> what the payment would do. */
export async function handlePreviewPayment(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = previewSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid preview body");
  try {
    return Response.json(await previewInstallmentPayment(await deps.getDb(), userId, id, parsed.data, deps.today()));
  } catch (e) {
    return failure(e, "preview");
  }
}

/**
 * POST /api/installments/:id/payments `{ rowId?, amount (EGP), date, categoryId?, spendingChannelId?, batchId }`
 * -> `{ payment }`. Saves one linked Ledger expense and debits the channel once, atomically.
 * A replayed `batchId` returns the first call's payment.
 */
export async function handlePayInstallment(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = paySchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid payment body");
  try {
    const payment = await payInstallment(await deps.getDb(), userId, id, parsed.data, deps.today());
    return Response.json({ payment });
  } catch (e) {
    return failure(e, "save");
  }
}

/** POST /api/installments/payments/:paymentId/undo -> immediate Undo: removes the link, reverses the expense. */
export async function handleUndoPayment(
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    const ok = await undoInstallmentPayment(await deps.getDb(), userId, id, deps.today());
    if (!ok) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    return failure(e, "undo");
  }
}

/**
 * GET /api/installments/:id/linkable?rowId&search&categoryId&channelId
 * -> the expenses the user can link to the plan's rows, with what each one is.
 */
export async function handleGetLinkable(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const params = new URL(req.url).searchParams;
  const rowId = optionalId(params.get("rowId"));
  const categoryId = optionalId(params.get("categoryId"));
  if (rowId === null || categoryId === null) return error(400, "invalid id");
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
    const view = await listLinkableExpenses(await deps.getDb(), userId, id, { rowId, categoryId, channelId, search, cursor: cursor ?? undefined });
    return Response.json(view);
  } catch (e) {
    return failure(e, "read");
  }
}

/**
 * POST /api/installments/:id/link `{ rowId, transactionId }` -> `{ payment }`.
 * Links a Ledger expense the user already recorded to one row, in full. The expense keeps its
 * fields and its channel is not charged again.
 */
export async function handleLinkExpense(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = linkSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid link body");
  try {
    const payment = await linkInstallmentExpense(await deps.getDb(), userId, id, parsed.data);
    return Response.json({ payment });
  } catch (e) {
    return failure(e, "link");
  }
}

/**
 * POST /api/installments/payments/:paymentId/unlink -> removes the link and keeps the expense:
 * it goes back to being ordinary spending.
 */
export async function handleUnlinkPayment(
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    const ok = await unlinkInstallmentPayment(await deps.getDb(), userId, id);
    if (!ok) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    return failure(e, "unlink");
  }
}

/**
 * POST /api/installments/:id/settle/preview `{ date, categoryId? }` -> what paying the plan off
 * would do: the exact amount, the rows it settles and the reserve it replaces.
 */
export async function handlePreviewSettlement(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = settlePreviewSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid preview body");
  try {
    return Response.json(
      await previewInstallmentSettlement(await deps.getDb(), userId, id, parsed.data, deps.today()),
    );
  } catch (e) {
    return failure(e, "preview");
  }
}

/**
 * POST /api/installments/:id/settle `{ amount (EGP), date, categoryId?, spendingChannelId?, batchId }`
 * -> `{ settlement }`. One Ledger expense for the exact sum of the unpaid remainders, allocated
 * across every row it covers. A replayed `batchId` returns the first call's payoff.
 */
export async function handleSettlePlan(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = settleSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid settlement body");
  try {
    const settlement = await settleInstallmentPlan(await deps.getDb(), userId, id, parsed.data, deps.today());
    return Response.json({ settlement });
  } catch (e) {
    return failure(e, "save");
  }
}

/** POST /api/installments/settlements/:id/undo -> immediate Undo: the expense and every allocation. */
export async function handleUndoSettlement(
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    const ok = await undoInstallmentSettlement(await deps.getDb(), userId, id, deps.today());
    if (!ok) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    return failure(e, "undo");
  }
}

/**
 * POST /api/installments/settlements/:id/unlink -> removes the whole allocation set and keeps the
 * expense: it goes back to being ordinary spending.
 */
export async function handleUnlinkSettlement(
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    const ok = await unlinkInstallmentSettlement(await deps.getDb(), userId, id);
    if (!ok) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    return failure(e, "unlink");
  }
}

/**
 * POST /api/installments/:id/cancel/preview -> what cancelling the plan would do: the unpaid
 * amount, the reserve it releases and the payments that stay.
 */
export async function handlePreviewCancellation(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    return Response.json(await previewInstallmentCancellation(await deps.getDb(), userId, id, deps.today()));
  } catch (e) {
    return failure(e, "preview");
  }
}

/**
 * POST /api/installments/:id/cancel `{ reason? }` -> `{ plan }`. The unpaid remainders are voided,
 * the current and future reserves are released and the payments stay.
 */
export async function handleCancelPlan(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = cancelSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid cancellation body");
  try {
    const plan = await cancelInstallmentPlan(await deps.getDb(), userId, id, parsed.data, deps.today());
    return Response.json({ plan });
  } catch (e) {
    return failure(e, "save");
  }
}

/** POST /api/installments/:id/restore/preview -> what restoring the plan would do. */
export async function handlePreviewRestore(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    return Response.json(await previewInstallmentRestore(await deps.getDb(), userId, id, deps.today()));
  } catch (e) {
    return failure(e, "preview");
  }
}

/** POST /api/installments/:id/restore -> `{ plan }`. The rows it had start reserving again. */
export async function handleRestorePlan(
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    const plan = await restoreInstallmentPlan(await deps.getDb(), userId, id, deps.today());
    return Response.json({ plan });
  } catch (e) {
    return failure(e, "save");
  }
}

/** DELETE /api/installments/:id -> removes a plan that has no linked payment. */
export async function handleDeletePlan(
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  try {
    const ok = await deleteInstallmentPlan(await deps.getDb(), userId, id);
    if (!ok) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    return failure(e, "delete");
  }
}

/**
 * POST /api/installments/fixed-items/:id/move/preview `{ nextDueDate, paymentsRemaining, ... }`
 * -> what the move would do: the plan, the reserve it takes over and Safe-to-Spend before and
 * after. Nothing is written.
 */
export async function handlePreviewFixedItemMove(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = moveSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid move body");
  try {
    return Response.json(await previewFixedItemMove(await deps.getDb(), userId, id, parsed.data, deps.today()));
  } catch (e) {
    return failure(e, "preview");
  }
}

/**
 * POST /api/installments/fixed-items/:id/move `{ nextDueDate, paymentsRemaining, requestId, ... }`
 * -> `{ planId, replayed }`. The cost is retired from the current cycle onward and exactly one
 * plan is activated, in one operation. A replayed request returns the first move's result.
 */
export async function handleMoveFixedItem(
  req: Request,
  rawId: string,
  userId: number | null,
  deps: InstallmentsDeps = defaultDeps,
): Promise<Response> {
  const id = parseId(rawId);
  if (id === null) return error(404, "not found");
  if (userId === null) return error(409, "no profile");
  const body = await jsonBody(req);
  if (body === null) return error(400, "invalid JSON");
  const parsed = moveSchema.safeParse(body);
  if (!parsed.success) return error(400, "invalid move body");
  if (!parsed.data.requestId) return error(400, "the request key is missing");
  try {
    return Response.json(await moveFixedItemToInstallments(await deps.getDb(), userId, id, parsed.data, deps.today()));
  } catch (e) {
    return failure(e, "save");
  }
}
