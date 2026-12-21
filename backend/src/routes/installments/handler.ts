import { z } from "zod";
import { getDb, type Db } from "@/db/client";
import { isRealDate, resolveToday, todayCairo } from "@/lib/today";
import { toPiasters } from "@masroof/domain/money";
import {
  createInstallmentPlan,
  InstallmentNotFoundError,
  InstallmentValidationError,
  listDaftar,
  payInstallment,
  previewInstallmentPayment,
  undoInstallmentPayment,
} from "@/services/installments";
import { isChannelLedgerConflict } from "@/services/channel-ledger";
import { channelConflictResponse } from "@/routes/channel-conflict";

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

const createSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  categoryId: z.number().int().positive().optional(),
  monthlyAmount: positiveEgp,
  nextDueDate: date,
  paymentsRemaining: z.number().int().min(1).max(600),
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

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

function failure(e: unknown, what: string): Response {
  if (e instanceof InstallmentValidationError) return error(400, e.message);
  if (e instanceof InstallmentNotFoundError) return error(404, "not found");
  if (isChannelLedgerConflict(e)) return channelConflictResponse(e);
  console.error(`installments ${what} failed`, e instanceof Error ? e.name : typeof e);
  return error(500, `could not ${what} installments`);
}

function parseId(raw: string): number | null {
  return /^\d{1,15}$/.test(raw) ? Number(raw) : null;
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
