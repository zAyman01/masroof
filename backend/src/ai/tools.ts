import { z } from "zod";
import { getCategories, SEED_CATEGORIES } from "../db/categories";
import type { Db } from "../db/client";
import { listMerchantMemoryKeys, listRecentTxns, listTxns } from "../db/repo";
import { CONFIG } from "@masroof/domain/config";
import { MAX_EVIDENCE } from "@masroof/domain/finding";
import { affordCheck, goalPlan, safeToSpend } from "@masroof/domain/formulas";
import { divRoundHalfUp, toPiasters } from "@masroof/domain/money";
import { detectRecurring } from "@masroof/domain/recurring";
import type { LedgerSnapshot } from "@masroof/domain/snapshot";
import { normalizeMerchant } from "@masroof/domain/text";
import type { Category, Piasters, Txn } from "@masroof/domain/types";
import { getFindings } from "../services/coach";
import { buildSnapshot } from "../services/ledger";
import type { ModelClient } from "./gemini";
import type { Locale } from "./grounding";
import { parseEntries } from "./parser";
import type { Draft } from "./postprocess";

/** Everything a tool runs with. Scoped to the session's user; the model cannot change it. */
export type ToolContext = {
  db: Db;
  userId: number;
  today: string;
  /** Profile language, for category names in results. Default `ar`. */
  locale?: Locale;
  /** Used by `parse_entries` only. Defaults to `getModel()` inside `parseEntries`. */
  model?: ModelClient;
  /** Wall clock for the duplicate check in `parse_entries`. Default `Date.now()`. */
  nowMs?: number;
  /** Receives `parse_entries` drafts as parsed (unclipped) for the UI; the model gets a clipped copy. */
  onDrafts?: (drafts: Draft[]) => void;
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

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MINUTE_MS = 60_000;
const ALL = "all_expenses";
const CATEGORY_KEYS = SEED_CATEGORIES.map((c) => c.key) as [string, ...string[]];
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
const date = z.string().regex(DATE_RE, "must be YYYY-MM-DD");

function categoryName(c: Category, locale: Locale): string {
  return locale === "ar" ? c.nameAr : c.nameEn;
}

type CategoryPick = { key: string; name: string; match: (t: Txn) => boolean };

async function pickCategory(db: Db, key: string, locale: Locale): Promise<CategoryPick> {
  if (key === ALL) {
    return { key, name: locale === "ar" ? "كل المصروفات" : "All expenses", match: (t) => t.type === "expense" };
  }
  const c = (await getCategories(db)).find((x) => x.key === key);
  if (!c) throw new Error(`Unknown category: ${key}`);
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
  enum: [...CATEGORY_KEYS, ALL],
  description: `Category key, or "${ALL}" for every expense.`,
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
    const drafts = await parseEntries(
      { text },
      {
        today: ctx.today,
        memory: await listMerchantMemoryKeys(ctx.db, ctx.userId),
        recent: await listRecentTxns(ctx.db, ctx.userId, nowMs - CONFIG.duplicateWindowMin * MINUTE_MS),
        nowMs,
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
  schema: z.strictObject({ category: z.enum([...CATEGORY_KEYS, ALL]), period: z.enum(PERIODS) }),
  parameters: { type: "object", properties: { category: CATEGORY_PARAM, period: PERIOD_PARAM }, required: ["category", "period"] },
  async run(ctx, { category, period }) {
    const s = await buildSnapshot(ctx.db, ctx.userId, ctx.today);
    const pick = await pickCategory(ctx.db, category, ctx.locale ?? "ar");
    const { ids, ...p } = periodSummary(s, pick, period);
    return { category, name: pick.name, ...p, evidenceIds: evidence(ids) };
  },
});

const comparePeriodsTool = defineTool({
  name: "compare_periods",
  description:
    "Compare one category between two periods: a.total, b.total, difference.amount (a minus b), changePct, with record ids. Use a=current, b=last for 'this month vs last month'.",
  schema: z.strictObject({ category: z.enum([...CATEGORY_KEYS, ALL]), a: z.enum(PERIODS), b: z.enum(PERIODS) }),
  parameters: {
    type: "object",
    properties: { category: CATEGORY_PARAM, a: PERIOD_PARAM, b: PERIOD_PARAM },
    required: ["category", "a", "b"],
  },
  async run(ctx, { category, a, b }) {
    const s = await buildSnapshot(ctx.db, ctx.userId, ctx.today);
    const pick = await pickCategory(ctx.db, category, ctx.locale ?? "ar");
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
        category: z.enum(CATEGORY_KEYS).optional(),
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
          category: { type: "string", enum: [...CATEGORY_KEYS], description: "Category key." },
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
    const cats = await getCategories(ctx.db);
    const byId = new Map(cats.map((c) => [c.id, c]));
    const cat = f.category ? cats.find((c) => c.key === f.category) : undefined;
    const type = f.type ?? cat?.kind ?? "expense";
    const merchant = f.merchant ? normalizeMerchant(f.merchant) : undefined;
    const matches = (await listTxns(ctx.db, ctx.userId, f.from ?? "0000-01-01", f.to ?? ctx.today))
      .filter((t) => type === "all" || t.type === type)
      .filter((t) => cat === undefined || t.categoryId === cat.id)
      .filter((t) => merchant === undefined || t.merchantNorm.includes(merchant))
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
            note: clip(t.note, NOTE_MAX),
            amount: t.amount,
          };
        }),
      ),
      evidenceIds: evidence(shown.map((t) => t.id)),
    };
  },
});

/** The agent's tools (SPEC §11): read-only, plus one parser that returns drafts. No write tool exists. */
export const TOOLS: readonly AgentTool[] = [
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
];
