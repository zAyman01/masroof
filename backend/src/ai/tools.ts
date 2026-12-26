import { z } from "zod";
import { getCategories } from "../db/categories";
import type { Db } from "../db/client";
import { getTxn, getUser, listFixedItems, listGoals, listMerchantMemoryKeys, listRecentTxns, listTargets, listTxns } from "../db/repo";
import { CONFIG } from "@masroof/domain/config";
import { MAX_EVIDENCE } from "@masroof/domain/finding";
import { affordCheck, goalPlan, safeToSpend } from "@masroof/domain/formulas";
import { divRoundHalfUp, toPiasters } from "@masroof/domain/money";
import { detectRecurring } from "@masroof/domain/recurring";
import type { LedgerSnapshot } from "@masroof/domain/snapshot";
import { foldText, normalizeDigits, normalizeMerchant } from "@masroof/domain/text";
import type { Category, Piasters, Txn } from "@masroof/domain/types";
import { getFindings } from "../services/coach";
import { buildSnapshot } from "../services/ledger";
import { isRealDate } from "../lib/today";
import { enforceRateLimit } from "../rate-limit";
import type { ModelClient } from "./model";
import type { Locale } from "./grounding";
import { parseEntries } from "./parser";
import type { Draft } from "./postprocess";
import { daftarTools } from "./daftar-tools";
import { channelTools } from "./channel-tools";
import { channelChangeTools } from "./channel-change-tools";
import type { ChannelChangeInput, ChannelChangePreview } from "../services/channel-change";
import { debtTools } from "./debt-tools";
import { installmentPlanTools } from "./installment-plan-tools";
import { installmentPaymentTools } from "./installment-payment-tools";
import { installmentLifecycleTools } from "./installment-lifecycle-tools";
import { gameyaTools } from "./gameya-tools";
import type { GameyaCreationPreview, GameyaPayoutPreview, GameyaCompletionPreview, GameyaCreationInput, GameyaPayoutInput, GameyaCompletionInput } from "../services/gameya-preview";
import type { NewInstallmentPlanInput, UpdateInstallmentPlanInput, PaymentPreview, InstallmentExpenseLinkPreview, SettlePreview, CancellationPreview, RestorePreview } from "../services/installments";
import type { InstallmentPlanPreview } from "../services/installment-plan-preview";
import { memoryTools, type MemoryAction } from "./memory-tools";
import { planTools } from "./plan-tools";
import { isInvalidEntry, resolveEntryCategory } from "../services/entry-edit";
import type { PlanAction } from "../services/plan-action-schema";

export type AgentAction = MemoryAction
  | { kind: "change_spending_channels"; input: ChannelChangeInput; preview: ChannelChangePreview; previewToken: string }
  | { kind: "create_gameya"; input: GameyaCreationInput; preview: GameyaCreationPreview; previewToken: string }
  | { kind: "record_gameya_payout"; planId: number; input: GameyaPayoutInput; preview: GameyaPayoutPreview; previewToken: string }
  | { kind: "complete_gameya_payout"; planId: number; input: GameyaCompletionInput; preview: GameyaCompletionPreview; previewToken: string }
  | { kind: "settle_installment_plan"; planId: number; input: { date: string; amount: Piasters; categoryId: number; spendingChannelId: number | null }; preview: SettlePreview; previewToken: string }
  | { kind: "cancel_installment_plan"; planId: number; input: { reason: string | null }; preview: CancellationPreview; previewToken: string }
  | { kind: "restore_installment_plan"; planId: number; preview: RestorePreview; previewToken: string }
  | { kind: "pay_installment"; planId: number; input: { rowId: number; amount: Piasters; date: string; categoryId: number; spendingChannelId: number | null }; preview: PaymentPreview; previewToken: string; categoryNameAr?: string; categoryNameEn?: string; channelName?: string | null }
  | { kind: "link_installment_expense"; planId: number; input: { rowId: number; transactionId: number }; preview: InstallmentExpenseLinkPreview; previewToken: string; categoryNameAr?: string; categoryNameEn?: string; channelName?: string | null }
  | { kind: "create_installment_plan"; input: NewInstallmentPlanInput; preview: InstallmentPlanPreview }
  | { kind: "update_installment_plan"; planId: number; input: UpdateInstallmentPlanInput; preview: InstallmentPlanPreview; previewToken: string }
  | { kind: "create_debt"; name: string; originalAmount: Piasters; notes: string | null; repayByDate: string | null }
  | { kind: "pay_debt"; debtId: number; debtName: string; amount: Piasters; date: string; categoryId: number; spendingChannelId: number | null; remainingBefore: Piasters; previewToken: string;
      safeToSpendBefore: { available: Piasters; safePerDay: Piasters }; safeToSpendAfter: { available: Piasters; safePerDay: Piasters };
      categoryNameAr?: string; categoryNameEn?: string; channelName?: string | null }
  | PlanAction
  | {
      kind: "update_profile";
      salary?: Piasters;
      payDay?: number;
      name?: string;
      language?: "ar" | "en";
    }
  | {
      kind: "delete_entry";
      entryId: number;
      expectedRevision: number;
      date: string;
      amount: Piasters;
      merchantNorm: string;
      note: string;
      categoryKey: string | null;
    }
  | {
      kind: "edit_entry";
      entryId: number;
      expectedRevision: number;
      previous: { date: string; amount: Piasters; type: "expense" | "income"; categoryKey: string | null; merchantNorm: string; note: string };
      date: string;
      amount: Piasters;
      type: "expense" | "income";
      categoryKey: string;
      merchantNorm: string;
      note: string;
    }
;

/** Everything a tool runs with. Scoped to the session's user; the model cannot change it. */
export type ToolContext = {
  db: Db;
  userId: number;
  today: string;
  /** Server-verified conversation identity and latest user input. */
  conversationId?: string;
  latestUserMessage?: string;
  /** Profile language, for category names in results. Default `ar`. */
  locale?: Locale;
  /** Used by `parse_entries` only. Defaults to `getModel()` inside `parseEntries`. */
  model?: ModelClient;
  /** Wall clock for the duplicate check in `parse_entries`. Default `Date.now()`. */
  nowMs?: number;
  /** Receives `parse_entries` drafts as parsed (unclipped) for the UI; the model gets a clipped copy. */
  onDrafts?: (drafts: Draft[]) => void;
  /** Receives proposed actions for confirmation cards in the UI. */
  onAction?: (action: AgentAction) => void;
  /**
   * Puts the masked identifiers back into the user's own words.
   *
   * The model sees the conversation with email addresses, phone numbers and the like replaced
   * by placeholders. When the model hands the user's words back to `parse_entries`, the API
   * restores them: the record that gets saved is the one the user actually said.
   */
  restore?: (text: string) => string;
};

export type ToolResult = Record<string, unknown>;

export type AgentTool = {
  name: string;
  description: string;
  schema: z.ZodType;
  /** JSON Schema for the model's function declaration (plain keywords only; Gemini rejects bounds). */
  parameters: Record<string, unknown>;
  /** Validates `args` with `schema`; invalid args give `{ error, evidenceIds: [] }`, never a throw. */
  run(ctx: ToolContext, args: unknown): Promise<ToolResult>;
};

/** Caps on user text inside tool results (global constraints). */
export const NOTE_MAX = 200;
export const MERCHANT_MAX = 60;

/**
 * What the model sees instead of a stored note.
 *
 * A note is the user's own free text: the part of the ledger that can name a person, a reason or
 * a place. The money around it is what the assistant reasons about, so the amount, the category,
 * the date and the merchant stay readable and the note does not. The model can ask for a note
 * deliberately, with `read_note`, and that call is counted and logged.
 */
export const PRIVATE_NOTE = "[private note]";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MINUTE_MS = 60_000;
const ALL = "all_expenses";
const PERIODS = ["current", "last", "last3"] as const;
type Period = (typeof PERIODS)[number];

// ------------------------------------------------------------------ helpers

/** Truncate by code points (never splits a surrogate pair). */
function clip(s: string, max: number): string {
  const cps = Array.from(s);
  return cps.length > max ? cps.slice(0, max).join("") : s;
}

/** 0 -> a, 25 -> z, 26 -> aa. Placeholder paths cannot contain digits, so lists are keyed by letters. */
export function letterKey(i: number): string {
  let s = "";
  let n = i;
  do {
    s = String.fromCharCode(97 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

function keyed<T>(items: T[]): Record<string, T> {
  return Object.fromEntries(items.map((x, i) => [letterKey(i), x]));
}

/** First-seen order, deduped, capped at MAX_EVIDENCE. */
function evidence(ids: Iterable<number>): number[] {
  return [...new Set(ids)].slice(0, MAX_EVIDENCE);
}

const sum = (txns: Txn[]): Piasters => txns.reduce((a, t) => a + t.amount, 0);

/** Plain-number percentage to one decimal, or null when the base is 0. */
function pct(part: number, base: number): number | null {
  if (base === 0) return null;
  return Math.round((part * 1000) / base) / 10;
}

const egp = z.union([z.number(), z.string()]).transform((v, ctx) => {
  try {
    const p = toPiasters(v);
    if (p > 0) return p;
  } catch {
    // falls through to the issue below
  }
  ctx.addIssue({ code: "custom", message: "must be a positive EGP amount, e.g. 3000 or \"1,250.50\"" });
  return z.NEVER;
});
const nonNegativeEgp = z.union([z.number(), z.string()]).transform((v, ctx) => {
  try {
    return toPiasters(v);
  } catch {
    ctx.addIssue({ code: "custom", message: "must be a non-negative EGP amount, e.g. 0 or 3000" });
    return z.NEVER;
  }
});
const date = z.string().regex(DATE_RE, "must be YYYY-MM-DD");

function categoryName(c: Category, locale: Locale): string {
  return locale === "ar" ? c.nameAr : c.nameEn;
}

type CategoryPick = { key: string; name: string; match: (t: Txn) => boolean };

async function pickCategory(db: Db, userId: number, key: string, locale: Locale): Promise<CategoryPick | null> {
  if (key === ALL) {
    return { key, name: locale === "ar" ? "كل المصروفات" : "All expenses", match: (t) => t.type === "expense" };
  }
  const c = (await getCategories(db, userId)).find((x) => x.key === key);
  if (!c) return null;
  return { key, name: categoryName(c, locale), match: (t) => t.categoryId === c.id && t.type === c.kind };
}

function periodTxns(s: LedgerSnapshot, period: Period): { txns: Txn[]; cycles: number } {
  const cycles = period === "current" ? [s.current] : period === "last" ? s.past.slice(0, 1) : s.past.slice(0, 3);
  return { txns: cycles.flatMap((c) => c.txns), cycles: cycles.length };
}

function periodSummary(s: LedgerSnapshot, pick: CategoryPick, period: Period) {
  const { txns, cycles } = periodTxns(s, period);
  const hits = txns.filter(pick.match);
  const total = sum(hits);
  return {
    period,
    cycles,
    total,
    count: hits.length,
    average: { amount: cycles > 0 && total >= 0 ? divRoundHalfUp(total, cycles) : null },
    ids: hits.map((t) => t.id),
  };
}

/** Detector metrics holding piasters: renamed into `{ amount }` so grounding formats them as money. */
export const PIASTER_METRICS: ReadonlySet<string> = new Set(["lastAmount", "previousAmount", "latest", "earliest", "median", "variableSpent", "remaining", "fixed", "income", "total"]);
/** Detector metrics holding a 0..1 share: exposed as `<name>Pct`. */
export const SHARE_METRICS: ReadonlySet<string> = new Set(["ratio", "share", "firstWeekShare", "threshold"]);
/** Detector metrics that are plain counts or day numbers (keys ending in `Pct` are plain too). */
export const PLAIN_METRICS: ReadonlySet<string> = new Set(["count", "cycles", "runOutDay", "lengthDays", "daysElapsed"]);

function exposeMetrics(metrics: Record<string, number>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(metrics)) {
    if (PIASTER_METRICS.has(k)) out[k] = { amount: Math.round(v) };
    else if (SHARE_METRICS.has(k)) out[`${k}Pct`] = Math.round(v * 1000) / 10;
    else out[k] = v;
  }
  return out;
}

function defineTool<S extends z.ZodType>(t: {
  name: string;
  description: string;
  schema: S;
  parameters: Record<string, unknown>;
  run(ctx: ToolContext, args: z.infer<S>): Promise<ToolResult> | ToolResult;
}): AgentTool {
  return {
    name: t.name,
    description: t.description,
    schema: t.schema,
    parameters: t.parameters,
    async run(ctx, args) {
      const parsed = t.schema.safeParse(args ?? {});
      if (!parsed.success) {
        const detail = parsed.error.issues.map((i) => `${i.path.join(".") || "args"}: ${i.message}`).join("; ");
        return { error: `Invalid arguments for ${t.name}: ${detail}`, evidenceIds: [] };
      }
      return t.run(ctx, parsed.data);
    },
  };
}

const NO_ARGS = { type: "object", properties: {} };
const CATEGORY_PARAM = {
  type: "string",
  description: `Category key from the user's categories, or "${ALL}" for every expense.`,
};
const PERIOD_PARAM = {
  type: "string",
  enum: [...PERIODS],
  description: "current = this pay cycle so far; last = the last completed cycle; last3 = the last three completed cycles.",
};

// -------------------------------------------------------------------- tools

const parseEntriesTool = defineTool({
  name: "parse_entries",
  description:
    "Turn what the user says they spent or earned into DRAFT records for a confirm card. Nothing is saved; the user confirms. Returns count and drafts.",
  schema: z.strictObject({ text: z.string().trim().min(1).max(CONFIG.capture.maxTextChars) }),
  parameters: {
    type: "object",
    properties: { text: { type: "string", description: "The user's words describing the spending or income, verbatim." } },
    required: ["text"],
  },
  async run(ctx, { text }) {
    const nowMs = ctx.nowMs ?? Date.now();
    // The model only ever saw the user's words with the identifiers masked. The API needs what
    // the user actually said, so the placeholders go back before the text is parsed.
    const original = ctx.restore ? ctx.restore(text) : text;
    const categories = await getCategories(ctx.db, ctx.userId);
    const drafts = await parseEntries(
      original,
      {
        today: ctx.today,
        memory: await listMerchantMemoryKeys(ctx.db, ctx.userId),
        recent: await listRecentTxns(ctx.db, ctx.userId, nowMs - CONFIG.duplicateWindowMin * MINUTE_MS),
        nowMs,
        customCategories: categories
          .filter((c) => c.userId !== null && !c.archived)
          .map((c) => ({ key: c.key, name: c.nameAr, kind: c.kind })),
      },
      ctx.model,
    );
    ctx.onDrafts?.(drafts);
    const safe: Draft[] = drafts.map((d) => ({ ...d, merchantNorm: clip(d.merchantNorm, MERCHANT_MAX), note: clip(d.note, NOTE_MAX) }));
    return {
      count: safe.length,
      expenseCount: safe.filter((d) => d.type === "expense").length,
      incomeCount: safe.filter((d) => d.type === "income").length,
      flaggedCount: safe.filter((d) => d.flags.length > 0).length,
      drafts: safe,
      evidenceIds: [],
    };
  },
});

const safeToSpendTool = defineTool({
  name: "safe_to_spend",
  description:
    "What the user can safely spend per day for the rest of this pay cycle: income, fixed, goal, variable, available, daysRemaining, safePerDay, reason ('ok' or 'overspent').",
  schema: z.strictObject({}),
  parameters: NO_ARGS,
  async run(ctx) {
    const r = safeToSpend(await buildSnapshot(ctx.db, ctx.userId, ctx.today));
    return { ...r, evidenceIds: evidence(r.evidenceIds) };
  },
});

const affordCheckTool = defineTool({
  name: "afford_check",
  description:
    "Figures after a purchase this cycle: available before and after, newSafePerDay, shortfall, goalDelayCycles, and the two options (pay_now, wait_next_cycle). Never a verdict.",
  schema: z.strictObject({ price: egp }),
  parameters: {
    type: "object",
    properties: { price: { type: "number", description: "Purchase price in EGP (pounds, not piasters)." } },
    required: ["price"],
  },
  async run(ctx, { price }) {
    const s = await buildSnapshot(ctx.db, ctx.userId, ctx.today);
    const base = safeToSpend(s);
    const r = affordCheck(s, price);
    return {
      price: { amount: price },
      available: base.available,
      availableAfter: r.availableAfter,
      newSafePerDay: r.newSafePerDay,
      shortfall: r.shortfall,
      goalDelayCycles: r.goalDelayCycles,
      daysRemaining: base.daysRemaining,
      options: r.options,
      evidenceIds: evidence(base.evidenceIds),
    };
  },
});

const goalPlanTool = defineTool({
  name: "goal_plan",
  description:
    "Plan for saving a target by a deadline: required per month, meanSurplus of recent cycles, feasible (true, false or 'unknown'), extendToMonths, freeNeeded and cutFrom (non-essential categories only).",
  schema: z.strictObject({ target: egp, deadline: date }),
  parameters: {
    type: "object",
    properties: {
      target: { type: "number", description: "Target amount in EGP." },
      deadline: { type: "string", description: "Deadline date, YYYY-MM-DD." },
    },
    required: ["target", "deadline"],
  },
  async run(ctx, { target, deadline }) {
    const s = await buildSnapshot(ctx.db, ctx.userId, ctx.today);
    // Builder's call: with exactly one goal, its saved amount counts; otherwise nothing is assumed saved.
    const saved = s.goals.length === 1 ? s.goals[0].saved : 0;
    const r = goalPlan(s, target, saved, deadline);
    const locale = ctx.locale ?? "ar";
    return {
      target: { amount: target },
      saved: { amount: saved },
      required: r.required,
      meanSurplus: r.meanSurplus,
      feasible: r.feasible,
      extendToMonths: r.extendToMonths,
      freeNeeded: r.freeNeeded,
      cutFrom: Object.fromEntries(
        r.cutFrom.map((c) => {
          const cat = s.categories[c.categoryId];
          return [cat.key, { name: categoryName(cat, locale), amount: c.amount }];
        }),
      ),
      evidenceIds: evidence(s.past.slice(0, 3).flatMap((c) => c.txns.map((t) => t.id))),
    };
  },
});

const detectRecurringTool = defineTool({
  name: "detect_recurring",
  description:
    "Recurring monthly charges (subscriptions, bills): each series with merchant, lastCharge, chargeCount, priceChangePct, and unreviewed flag.",
  schema: z.strictObject({}),
  parameters: NO_ARGS,
  async run(ctx) {
    const series = detectRecurring(await buildSnapshot(ctx.db, ctx.userId, ctx.today));
    const changed = series.filter((x) => x.priceChangePct !== null && x.priceChangePct !== 0);
    return {
      seriesCount: series.length,
      priceChangeCount: changed.length,
      // No review state is stored yet, so every series is unreviewed.
      unreviewedCount: series.length,
      series: keyed(
        series.map((x) => ({
          merchant: clip(x.merchantNorm, MERCHANT_MAX),
          lastCharge: { amount: x.lastAmount },
          chargeCount: x.amounts.length,
          priceChangePct: x.priceChangePct,
          unreviewed: true,
          evidenceIds: x.evidenceIds.slice(-MAX_EVIDENCE),
        })),
      ),
      evidenceIds: evidence(series.flatMap((x) => x.evidenceIds.slice(-1))),
    };
  },
});

const getFindingsTool = defineTool({
  name: "get_findings",
  description:
    "Pattern Coach findings, ranked, with evidence. suppressed=true means not enough history (fewer than three completed cycles) to judge. card 'review' means review only, never cut.",
  schema: z.strictObject({}),
  parameters: NO_ARGS,
  async run(ctx) {
    const r = await getFindings(ctx.db, ctx.userId, ctx.today);
    return {
      suppressed: r.suppressed,
      count: r.findings.length,
      findings: keyed(
        r.findings.map((f) => ({
          key: f.key,
          type: f.type,
          subject: clip(f.key.split(":")[1] ?? "", MERCHANT_MAX),
          card: f.card,
          impactType: f.impactType,
          confidence: f.confidence,
          impact: f.impact,
          metrics: exposeMetrics(f.metrics),
          evidenceIds: f.evidenceIds,
        })),
      ),
      targetCount: r.targets.length,
      evidenceIds: evidence(r.findings.flatMap((f) => f.evidenceIds)),
    };
  },
});

const monthSummaryTool = defineTool({
  name: "month_summary",
  description:
    "Summary of one pay cycle: total expenses, income, recordCount, per-category totals, and the top category changes vs the cycle before it, with record ids. cycle_offset 0 = current cycle, 1 = last completed, 2 = the one before.",
  schema: z.strictObject({ cycle_offset: z.number().int().min(0).max(CONFIG.lookbackCycles).default(0) }),
  parameters: {
    type: "object",
    properties: { cycle_offset: { type: "integer", description: "0 = current cycle, 1 = last completed cycle, and so on." } },
  },
  async run(ctx, { cycle_offset }) {
    const s = await buildSnapshot(ctx.db, ctx.userId, ctx.today);
    const cycle = cycle_offset === 0 ? s.current : s.past[cycle_offset - 1];
    if (!cycle) return { error: "No records for that cycle.", evidenceIds: [] };
    const prev = s.past[cycle_offset];
    const locale = ctx.locale ?? "ar";
    const expenses = cycle.txns.filter((t) => t.type === "expense");
    const byCat = (txns: Txn[], id: number) => txns.filter((t) => t.type === "expense" && t.categoryId === id);
    const cats = Object.values(s.categories).filter((c) => c.kind === "expense");

    const categories = Object.fromEntries(
      cats
        .map((c) => ({ c, hits: byCat(cycle.txns, c.id) }))
        .filter(({ hits }) => hits.length > 0)
        .map(({ c, hits }) => [c.key, { name: categoryName(c, locale), total: sum(hits), count: hits.length }]),
    );

    const changes = prev
      ? cats
          .map((c) => {
            const cur = byCat(cycle.txns, c.id);
            const before = sum(byCat(prev.txns, c.id));
            return { c, cur, now: sum(cur), before, diff: sum(cur) - before };
          })
          .filter((x) => x.diff !== 0)
          .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff) || x.c.id - y.c.id)
          .slice(0, 3)
          .map((x) => ({
            category: x.c.key,
            name: categoryName(x.c, locale),
            current: { total: x.now },
            previous: { total: x.before },
            difference: { amount: x.diff },
            changePct: pct(x.diff, x.before),
            evidenceIds: x.cur.map((t) => t.id).slice(0, MAX_EVIDENCE),
          }))
      : [];

    return {
      isCurrent: cycle_offset === 0,
      total: sum(expenses),
      income: sum(cycle.txns.filter((t) => t.type === "income")),
      recordCount: cycle.txns.length,
      categories,
      hasPrevious: prev !== undefined,
      changes: keyed(changes),
      evidenceIds: evidence(changes.length > 0 ? changes.flatMap((c) => c.evidenceIds) : cycle.txns.map((t) => t.id)),
    };
  },
});

const categoryTotalTool = defineTool({
  name: "category_total",
  description: "Total, count and per-cycle average for one category over a period, with record ids.",
  schema: z.strictObject({ category: z.string().min(1), period: z.enum(PERIODS) }),
  parameters: { type: "object", properties: { category: CATEGORY_PARAM, period: PERIOD_PARAM }, required: ["category", "period"] },
  async run(ctx, { category, period }) {
    const s = await buildSnapshot(ctx.db, ctx.userId, ctx.today);
    const pick = await pickCategory(ctx.db, ctx.userId, category, ctx.locale ?? "ar");
    if (!pick) return { error: "Unknown category.", evidenceIds: [] };
    const { ids, ...p } = periodSummary(s, pick, period);
    return { category, name: pick.name, ...p, evidenceIds: evidence(ids) };
  },
});

const comparePeriodsTool = defineTool({
  name: "compare_periods",
  description:
    "Compare one category between two periods: a.total, b.total, difference.amount (a minus b), changePct, with record ids. Use a=current, b=last for 'this month vs last month'.",
  schema: z.strictObject({ category: z.string().min(1), a: z.enum(PERIODS), b: z.enum(PERIODS) }),
  parameters: {
    type: "object",
    properties: { category: CATEGORY_PARAM, a: PERIOD_PARAM, b: PERIOD_PARAM },
    required: ["category", "a", "b"],
  },
  async run(ctx, { category, a, b }) {
    const s = await buildSnapshot(ctx.db, ctx.userId, ctx.today);
    const pick = await pickCategory(ctx.db, ctx.userId, category, ctx.locale ?? "ar");
    if (!pick) return { error: "Unknown category.", evidenceIds: [] };
    const { ids: idsA, ...pa } = periodSummary(s, pick, a);
    const { ids: idsB, ...pb } = periodSummary(s, pick, b);
    return {
      category,
      name: pick.name,
      a: pa,
      b: pb,
      difference: { amount: pa.total - pb.total },
      changePct: pct(pa.total - pb.total, pb.total),
      evidenceIds: evidence([...idsA, ...idsB]),
    };
  },
});

const searchRecordsTool = defineTool({
  name: "search_records",
  description:
    "Find the user's records by category, merchant, date range, amount range (EGP) and type. Newest first, at most 20 shown. count and total cover every match; type 'all' gives expense.total and income.total instead of total.",
  schema: z.strictObject({
    filters: z
      .strictObject({
        category: z.string().optional(),
        query: z.string().trim().min(1).max(NOTE_MAX).optional(),
        merchant: z.string().trim().min(1).max(MERCHANT_MAX).optional(),
        from: date.optional(),
        to: date.optional(),
        minAmount: egp.optional(),
        maxAmount: egp.optional(),
        type: z.enum(["expense", "income", "all"]).optional(),
        limit: z.number().int().min(1).max(20).default(10),
      })
      .default({ limit: 10 }),
  }),
  parameters: {
    type: "object",
    properties: {
      filters: {
        type: "object",
        properties: {
          category: { type: "string", description: "Category key." },
          query: { type: "string", description: "Text in merchant or either category name. Private notes are excluded." },
          merchant: { type: "string", description: "Part of the merchant name." },
          from: { type: "string", description: "First date, YYYY-MM-DD." },
          to: { type: "string", description: "Last date, YYYY-MM-DD." },
          minAmount: { type: "number", description: "Minimum amount in EGP." },
          maxAmount: { type: "number", description: "Maximum amount in EGP." },
          type: {
            type: "string",
            enum: ["expense", "income", "all"],
            description: "Record type. Default: the category's type, else expense. 'all' returns separate expense and income totals.",
          },
          limit: { type: "integer", description: "Records to show, at most 20. Default 10." },
        },
      },
    },
  },
  async run(ctx, { filters: f }) {
    const locale = ctx.locale ?? "ar";
    const cats = await getCategories(ctx.db, ctx.userId);
    const byId = new Map(cats.map((c) => [c.id, c]));
    const cat = f.category ? cats.find((c) => c.key === f.category) : undefined;
    if (f.category && !cat) return { error: "Unknown category.", evidenceIds: [] };
    if ((f.from && !isRealDate(f.from)) || (f.to && !isRealDate(f.to)) || (f.from && f.to && f.from > f.to)) {
      return { error: "Invalid date range.", evidenceIds: [] };
    }
    if (f.minAmount !== undefined && f.maxAmount !== undefined && f.minAmount > f.maxAmount) {
      return { error: "Invalid amount range.", evidenceIds: [] };
    }
    const type = f.type ?? cat?.kind ?? "expense";
    const merchant = f.merchant ? normalizeMerchant(f.merchant) : undefined;
    const foldQuery = (s: string) => foldText(normalizeDigits(s));
    const query = f.query ? foldQuery(f.query) : undefined;
    const matches = (await listTxns(ctx.db, ctx.userId, f.from ?? "0000-01-01", f.to ?? "9999-12-31"))
      .filter((t) => type === "all" || t.type === type)
      .filter((t) => cat === undefined || t.categoryId === cat.id)
      .filter((t) => merchant === undefined || t.merchantNorm.includes(merchant))
      .filter((t) => {
        if (!query) return true;
        const category = byId.get(t.categoryId);
        return [t.merchantNorm, category?.nameAr ?? "", category?.nameEn ?? ""]
          .some((value) => foldQuery(value).includes(query));
      })
      .filter((t) => f.minAmount === undefined || t.amount >= f.minAmount)
      .filter((t) => f.maxAmount === undefined || t.amount <= f.maxAmount)
      .sort((x, y) => (x.date === y.date ? y.id - x.id : x.date < y.date ? 1 : -1));
    const shown = matches.slice(0, f.limit);
    const totals =
      type === "all"
        ? {
            expense: { total: sum(matches.filter((t) => t.type === "expense")) },
            income: { total: sum(matches.filter((t) => t.type === "income")) },
          }
        : { total: sum(matches) };
    return {
      type,
      count: matches.length,
      ...totals,
      shown: shown.length,
      records: keyed(
        shown.map((t) => {
          const c = byId.get(t.categoryId);
          return {
            id: t.id,
            date: t.date,
            type: t.type,
            category: c?.key ?? null,
            categoryName: c ? categoryName(c, locale) : null,
            merchant: clip(t.merchantNorm, MERCHANT_MAX),
            note: t.note ? PRIVATE_NOTE : "",
            amount: t.amount,
          };
        }),
      ),
      evidenceIds: evidence(shown.map((t) => t.id)),
    };
  },
});

const listGoalsTool = defineTool({
  name: "list_goals",
  description: "List the user's current savings goals with id, name, target, saved, monthlyContribution, deadline, and plan feasibility.",
  schema: z.strictObject({}),
  parameters: NO_ARGS,
  async run(ctx) {
    const goals = await listGoals(ctx.db, ctx.userId);
    const s = goals.length > 0 ? await buildSnapshot(ctx.db, ctx.userId, ctx.today) : null;
    return {
      count: goals.length,
      goals: keyed(
        goals.map((g) => {
          const plan = s && g.deadline ? goalPlan(s, g.target, g.saved, g.deadline) : null;
          return {
            id: g.id,
            name: clip(g.name, 60),
            target: { amount: g.target },
            saved: { amount: g.saved },
            monthlyContribution: { amount: g.monthlyContribution },
            deadline: g.deadline,
            required: plan ? plan.required : null,
            feasible: plan ? plan.feasible : "unknown",
          };
        }),
      ),
      evidenceIds: [],
    };
  },
});

const getSettingsOverviewTool = defineTool({
  name: "get_settings_overview",
  description: "Get the user's salary, payDay, monthly fixed bills, and active budget targets.",
  schema: z.strictObject({}),
  parameters: NO_ARGS,
  async run(ctx) {
    const locale = ctx.locale ?? "ar";
    const [user, fixed, targets, cats] = await Promise.all([
      getUser(ctx.db, ctx.userId),
      listFixedItems(ctx.db, ctx.userId),
      listTargets(ctx.db, ctx.userId),
      getCategories(ctx.db, ctx.userId),
    ]);
    const catById = new Map(cats.map((c) => [c.id, c]));
    return {
      salary: { amount: user.salary },
      payDay: user.payDay,
      fixedCount: fixed.length,
      fixedItems: keyed(
        fixed.map((f) => {
          const cat = catById.get(f.categoryId);
          return {
            id: f.id,
            name: clip(f.name, 60),
            categoryKey: cat?.key ?? null,
            categoryName: cat ? categoryName(cat, locale) : null,
            expected: { amount: f.expectedAmount },
          };
        }),
      ),
      targetCount: targets.length,
      targets: keyed(
        targets.map((t) => {
          const cat = t.categoryId !== null ? catById.get(t.categoryId) : undefined;
          return {
            id: t.id,
            kind: t.kind,
            categoryKey: cat?.key ?? null,
            categoryName: cat ? categoryName(cat, locale) : null,
            targetAmount: t.amount !== null ? { amount: t.amount } : null,
          };
        }),
      ),
      evidenceIds: [],
    };
  },
});

const proposeProfileTool = defineTool({
  name: "propose_profile",
  description:
    "Prepare a confirmation card to update the user's monthly salary (EGP), payDay (1..31), display name, or language ('ar' or 'en'). Nothing is saved until confirmed.",
  schema: z
    .strictObject({
      salary: nonNegativeEgp.optional(),
      payDay: z.number().int().min(1).max(31).optional(),
      name: z.string().trim().min(1).max(60).optional(),
      language: z.enum(["ar", "en"]).optional(),
    })
    .refine(
      (b) => b.salary !== undefined || b.payDay !== undefined || b.name !== undefined || b.language !== undefined,
      "Provide at least one field to update",
    ),
  parameters: {
    type: "object",
    properties: {
      salary: { type: "number", description: "New monthly salary in EGP." },
      payDay: { type: "integer", description: "New pay day of month (1 to 31)." },
      name: { type: "string", description: "New display name." },
      language: { type: "string", enum: ["ar", "en"], description: "New app language preference ('ar' or 'en')." },
    },
  },
  async run(ctx, args) {
    ctx.onAction?.({ kind: "update_profile", ...args });
    return {
      ...(args.salary !== undefined ? { salary: { amount: args.salary } } : {}),
      ...(args.payDay !== undefined ? { payDay: args.payDay } : {}),
      ...(args.name !== undefined ? { name: args.name } : {}),
      ...(args.language !== undefined ? { language: args.language } : {}),
      evidenceIds: [],
    };
  },
});

const proposeEntryUndoTool = defineTool({
  name: "propose_entry_undo",
  description:
    "Prepare a confirmation card to delete one specific transaction by its entryId (find entryId via search_records first). Nothing is deleted until the user confirms.",
  schema: z.strictObject({ entryId: z.number().int().positive() }),
  parameters: {
    type: "object",
    properties: { entryId: { type: "integer", description: "The transaction id from search_records." } },
    required: ["entryId"],
  },
  async run(ctx, { entryId }) {
    const locale = ctx.locale ?? "ar";
    // One row by id, not the user's whole history read into memory.
    const state = await ctx.db.getTxnChannelState(ctx.userId, entryId);
    const match = await getTxn(ctx.db, ctx.userId, entryId);
    if (!state || !match) return { error: "Entry not found.", evidenceIds: [] };
    if (match.source === "salary") return { error: "Manage regular income in Channels.", evidenceIds: [] };
    const cat = (await getCategories(ctx.db, ctx.userId)).find((c) => c.id === match.categoryId);
    ctx.onAction?.({
      kind: "delete_entry",
      entryId: match.id,
      expectedRevision: state.revision,
      date: match.date,
      amount: match.amount,
      merchantNorm: match.merchantNorm,
      note: match.note,
      categoryKey: cat?.key ?? null,
    });
    return {
      entryId: match.id,
      amount: match.amount,
      categoryName: cat ? categoryName(cat, locale) : null,
      merchant: clip(match.merchantNorm, MERCHANT_MAX),
      note: match.note ? PRIVATE_NOTE : "",
      evidenceIds: [match.id],
    };
  },
});

const proposeEntryEditTool = defineTool({
  name: "propose_entry_edit",
  description:
    "Prepare a confirmation card to edit an existing transaction's amount (EGP), type, categoryKey, date, merchantNorm, or note (find entryId via search_records first). Nothing is changed until the user confirms.",
  schema: z
    .strictObject({
      entryId: z.number().int().positive(),
      amount: egp.optional(),
      type: z.enum(["expense", "income"]).optional(),
      categoryKey: z.string().optional(),
      date: date.optional(),
      merchantNorm: z.string().trim().max(MERCHANT_MAX).optional(),
      note: z.string().trim().max(NOTE_MAX).optional(),
    })
    .refine(
      (b) =>
        b.amount !== undefined ||
        b.type !== undefined ||
        b.categoryKey !== undefined ||
        b.date !== undefined ||
        b.merchantNorm !== undefined ||
        b.note !== undefined,
      "Provide at least one field to edit",
    ),
  parameters: {
    type: "object",
    properties: {
      entryId: { type: "integer", description: "The transaction id from search_records." },
      amount: { type: "number", description: "New amount in EGP." },
      type: { type: "string", enum: ["expense", "income"], description: "Entry type." },
      categoryKey: { type: "string", description: "Category key matching the entry type." },
      date: { type: "string", description: "New date YYYY-MM-DD." },
      merchantNorm: { type: "string", description: "Updated merchant/place text." },
      note: { type: "string", description: "Updated note text." },
    },
    required: ["entryId"],
  },
  async run(ctx, args) {
    const locale = ctx.locale ?? "ar";
    // One row by id, not the user's whole history read into memory.
    const state = await ctx.db.getTxnChannelState(ctx.userId, args.entryId);
    const match = await getTxn(ctx.db, ctx.userId, args.entryId);
    if (!state || !match) return { error: "Entry not found. Call search_records first.", evidenceIds: [] };
    if (match.source === "salary") return { error: "Manage regular income in Channels.", evidenceIds: [] };
    if (args.date !== undefined && !isRealDate(args.date)) {
      return { error: "Date must be a real YYYY-MM-DD calendar date.", evidenceIds: [] };
    }
    const cats = await getCategories(ctx.db, ctx.userId);
    const nextType = args.type ?? match.type;
    let nextCat;
    try {
      nextCat = resolveEntryCategory(cats, match, args);
    } catch (error) {
      if (!isInvalidEntry(error)) throw error;
      return { error: (error as Error).message, evidenceIds: [] };
    }

    const nextAmount = args.amount ?? match.amount;
    const nextDate = args.date ?? match.date;
    const nextMerchant = args.merchantNorm !== undefined ? normalizeMerchant(args.merchantNorm) : match.merchantNorm;
    const nextNote = args.note === undefined ? match.note : (ctx.restore?.(args.note) ?? args.note);
    if (nextNote.length > NOTE_MAX) return { error: "Note must be at most 200 characters.", evidenceIds: [] };

    ctx.onAction?.({
      kind: "edit_entry",
      entryId: match.id,
      expectedRevision: state.revision,
      previous: {
        date: match.date, amount: match.amount, type: match.type,
        categoryKey: cats.find((c) => c.id === match.categoryId)?.key ?? null,
        merchantNorm: match.merchantNorm, note: match.note,
      },
      date: nextDate,
      amount: nextAmount,
      type: nextType,
      categoryKey: nextCat.key,
      merchantNorm: nextMerchant,
      note: nextNote,
    });
    return {
      entryId: match.id,
      amount: nextAmount,
      previous: { amount: match.amount },
      categoryKey: nextCat.key,
      categoryName: categoryName(nextCat, locale),
      merchant: clip(nextMerchant, MERCHANT_MAX),
      note: nextNote ? PRIVATE_NOTE : "",
      evidenceIds: [match.id],
    };
  },
});

/** The agent's tools: read-only plus draft/action proposers. No tool writes directly to the database. */
/**
 * Reads one stored note.
 *
 * The escape hatch for the private note marker: the model can see that a record has a note and
 * ask for it deliberately. Every read is counted against a rate limit and logged, so widening the
 * view is visible rather than silent. The note text itself is never written to the log.
 */
const readNoteTool = defineTool({
  name: "read_note",
  description:
    "Read the private note on one record. Tool results show a note as [private note]; call this only when the user's question actually needs what the note says.",
  schema: z.strictObject({ entryId: z.number().int().positive() }),
  parameters: {
    type: "object",
    properties: { entryId: { type: "integer", description: "The transaction id whose note to read." } },
    required: ["entryId"],
  },
  async run(ctx, { entryId }) {
    const limit = await enforceRateLimit(ctx.db, `user:${ctx.userId}`, "note_read", new Date(ctx.nowMs ?? Date.now()));
    if (!limit.allowed) {
      return { error: "Too many note reads for now. Answer with what you already have.", evidenceIds: [] };
    }
    const match = await getTxn(ctx.db, ctx.userId, entryId);
    if (!match) return { error: "Entry not found.", evidenceIds: [] };
    // The note is never logged; only who read it and which record.
    console.log(`read_note: user ${ctx.userId} read the note on entry ${match.id}`);
    return {
      entryId: match.id,
      note: clip(match.note, NOTE_MAX),
      evidenceIds: [match.id],
    };
  },
});

export const TOOLS: readonly AgentTool[] = [
  ...installmentPlanTools,
  ...installmentPaymentTools,
  ...installmentLifecycleTools,
  ...gameyaTools,
  ...memoryTools,
  ...daftarTools,
  ...channelTools,
  ...channelChangeTools,
  ...debtTools,
  parseEntriesTool,
  safeToSpendTool,
  affordCheckTool,
  goalPlanTool,
  detectRecurringTool,
  getFindingsTool,
  monthSummaryTool,
  categoryTotalTool,
  comparePeriodsTool,
  searchRecordsTool,
  listGoalsTool,
  getSettingsOverviewTool,
  ...planTools,
  proposeProfileTool,
  proposeEntryUndoTool,
  proposeEntryEditTool,
  readNoteTool,
];
