import { z } from "zod";
import { getCategories } from "../db/categories";
import { listFixedItems, listGoals, listTargets, type TargetKind } from "../db/repo";
import { MAX_EVIDENCE } from "@masroof/domain/finding";
import { goalPlan } from "@masroof/domain/formulas";
import { toPiasters } from "@masroof/domain/money";
import { foldText } from "@masroof/domain/text";
import type { Category } from "@masroof/domain/types";
import { getFindings } from "../services/coach";
import { buildSnapshot } from "../services/ledger";
import { safeToSpend } from "@masroof/domain/formulas";
import { isRealDate } from "../lib/today";
import type { Locale } from "./grounding";
import type { PlanAction } from "../services/plan-action-schema";
import { planActionToken } from "../services/plan-action-token";
import type { AgentTool, ToolContext, ToolResult } from "./tools";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function clip(s: string, max: number): string {
  const cps = Array.from(s);
  return cps.length > max ? cps.slice(0, max).join("") : s;
}

/** First-seen order, deduped, capped at MAX_EVIDENCE. */
function evidence(ids: Iterable<number>): number[] {
  return [...new Set(ids)].slice(0, MAX_EVIDENCE);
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

type PlanProposal = PlanAction extends infer A ? A extends PlanAction ? Omit<A, "previewToken"> : never : never;
function proposePlanAction(ctx: ToolContext, action: PlanProposal) {
  ctx.onAction?.({ ...action, previewToken: planActionToken(ctx.userId, action) } as PlanAction);
}

const proposeGoalTool = defineTool({
  name: "propose_goal",
  description:
    "Prepare a confirmation card to create a new savings goal or update an existing goal, with live feasibility plan. Nothing is saved until the user confirms.",
  schema: z.strictObject({
    mode: z.enum(["create", "update"]).default("create"),
    goalId: z.number().int().positive().optional(),
    name: z.string().trim().min(1).max(60).optional(),
    target: egp.optional(),
    deadline: date.optional(),
    saved: nonNegativeEgp.optional(),
    monthlyContribution: nonNegativeEgp.optional(),
  }),
  parameters: {
    type: "object",
    properties: {
      mode: { type: "string", enum: ["create", "update"], description: "create a new goal or update an existing goal." },
      goalId: { type: "integer", description: "Goal id when mode is update." },
      name: { type: "string", description: "Goal name (required for create; can also identify an existing goal to update)." },
      target: { type: "number", description: "Target amount in EGP (required for create)." },
      deadline: { type: "string", description: "Future target date YYYY-MM-DD (required for create)." },
      saved: { type: "number", description: "Amount already saved in EGP (default 0)." },
      monthlyContribution: { type: "number", description: "Optional monthly amount reserved from safe-to-spend in EGP." },
    },
    required: ["mode"],
  },
  async run(ctx, args) {
    const locale = ctx.locale ?? "ar";
    const s = await buildSnapshot(ctx.db, ctx.userId, ctx.today);
    if (args.mode === "create") {
      if (!args.name || args.target === undefined || !args.deadline) {
        return { error: "Creating a goal requires name, target amount in EGP, and future deadline YYYY-MM-DD.", evidenceIds: [] };
      }
      if (!isRealDate(args.deadline) || args.deadline <= ctx.today) {
        return { error: "Deadline must be a valid calendar date after today.", evidenceIds: [] };
      }
      const saved = args.saved ?? 0;
      if (saved > args.target) {
        return { error: "Saved amount cannot exceed target amount.", evidenceIds: [] };
      }
      const monthlyContribution = args.monthlyContribution ?? 0;
      const plan = goalPlan(s, args.target, saved, args.deadline);
      proposePlanAction(ctx, {
        kind: "create_goal",
        name: args.name,
        target: args.target,
        saved,
        deadline: args.deadline,
        monthlyContribution,
      });
      return {
        mode: "create",
        name: args.name,
        target: { amount: args.target },
        saved: { amount: saved },
        deadline: args.deadline,
        monthlyContribution: { amount: monthlyContribution },
        required: plan.required,
        meanSurplus: plan.meanSurplus,
        feasible: plan.feasible,
        extendToMonths: plan.extendToMonths,
        freeNeeded: plan.freeNeeded,
        cutFrom: Object.fromEntries(
          plan.cutFrom.map((c) => {
            const cat = s.categories[c.categoryId];
            return [cat.key, { name: categoryName(cat, locale), amount: c.amount }];
          }),
        ),
        evidenceIds: evidence(s.past.slice(0, 3).flatMap((c) => c.txns.map((t) => t.id))),
      };
    }

    const goals = await listGoals(ctx.db, ctx.userId);
    let existing = args.goalId !== undefined ? goals.find((g) => g.id === args.goalId) : undefined;
    if (args.goalId === undefined && !existing && args.name) {
      const folded = foldText(args.name);
      const exact = goals.filter((g) => foldText(g.name) === folded);
      if (exact.length === 1) existing = exact[0];
    }
    if (!existing) {
      return { error: "Could not find the goal to update. Call list_goals to inspect existing goals.", evidenceIds: [] };
    }
    const nextName = args.name ?? existing.name;
    const nextTarget = args.target ?? existing.target;
    const nextSaved = args.saved ?? existing.saved;
    const nextDeadline = args.deadline ?? existing.deadline;
    const nextMonthly = args.monthlyContribution ?? existing.monthlyContribution;
    if (nextSaved > nextTarget) {
      return { error: "Saved amount cannot exceed target amount.", evidenceIds: [] };
    }
    if (nextDeadline !== null && args.deadline !== undefined && (!isRealDate(nextDeadline) || nextDeadline <= ctx.today)) {
      return { error: "Deadline must be a valid calendar date after today.", evidenceIds: [] };
    }
    const plan = nextDeadline !== null ? goalPlan(s, nextTarget, nextSaved, nextDeadline) : null;
    const cutFrom = plan
      ? Object.fromEntries(
          plan.cutFrom.map((c) => {
            const cat = s.categories[c.categoryId];
            return [cat.key, { name: categoryName(cat, locale), amount: c.amount }];
          }),
        )
      : {};
    proposePlanAction(ctx, {
      kind: "update_goal",
      goalId: existing.id,
      previous: existing,
      name: nextName,
      target: nextTarget,
      saved: nextSaved,
      deadline: nextDeadline,
      monthlyContribution: nextMonthly,
    });
    return {
      mode: "update",
      goalId: existing.id,
      name: nextName,
      target: { amount: nextTarget },
      saved: { amount: nextSaved },
      deadline: nextDeadline,
      monthlyContribution: { amount: nextMonthly },
      required: plan ? plan.required : null,
      meanSurplus: plan ? plan.meanSurplus : null,
      feasible: plan ? plan.feasible : "unknown",
      extendToMonths: plan ? plan.extendToMonths : null,
      freeNeeded: plan ? plan.freeNeeded : null,
      cutFrom,
      evidenceIds: evidence(s.past.slice(0, 3).flatMap((c) => c.txns.map((t) => t.id))),
    };
  },
});

const proposeFixedItemTool = defineTool({
  name: "propose_fixed_item",
  description:
    "Prepare a confirmation card to add or update a recurring monthly fixed bill (rent, electricity, water, gas, education, internet_mobile, subscriptions). Pass fixedItemId from get_settings_overview when renaming an existing bill. Nothing is saved until confirmed.",
  schema: z.strictObject({
    fixedItemId: z.number().int().positive().optional(),
    name: z.string().trim().min(1).max(60),
    categoryKey: z.string().min(1),
    expected: egp,
  }),
  parameters: {
    type: "object",
    properties: {
      fixedItemId: { type: "integer", description: "Optional existing fixed item id from get_settings_overview to edit/rename in place." },
      name: { type: "string", description: "Name of the fixed bill, e.g. Rent or Fiber internet." },
      categoryKey: { type: "string", description: "Expense category key from the user's categories." },
      expected: { type: "number", description: "Expected monthly amount in EGP." },
    },
    required: ["name", "categoryKey", "expected"],
  },
  async run(ctx, args) {
    const locale = ctx.locale ?? "ar";
    let existing = null;
    if (args.fixedItemId !== undefined) {
      existing = (await listFixedItems(ctx.db, ctx.userId)).find((f) => f.id === args.fixedItemId) ?? null;
      if (!existing) {
        return { error: "Could not find the fixed item to update. Call get_settings_overview first.", evidenceIds: [] };
      }
    }
    const cat = (await getCategories(ctx.db, ctx.userId)).find((c) => c.key === args.categoryKey);
    if (!cat || cat.kind !== "expense") {
      return { error: "Unknown expense category.", evidenceIds: [] };
    }
    if (args.fixedItemId === undefined) {
      const matches = (await listFixedItems(ctx.db, ctx.userId)).filter(
        i => i.categoryId === cat.id && foldText(i.name) === foldText(args.name),
      );
      if (matches.length > 1) return { error: "Multiple matching fixed items. Specify an id.", evidenceIds: [] };
      existing = matches[0] ?? null;
    }
    proposePlanAction(ctx, {
      kind: "upsert_fixed_item",
      previous: existing,
      ...(args.fixedItemId !== undefined ? { fixedItemId: args.fixedItemId } : {}),
      name: args.name,
      categoryKey: args.categoryKey,
      expected: args.expected,
    });
    return {
      ...(args.fixedItemId !== undefined ? { fixedItemId: args.fixedItemId } : {}),
      name: args.name,
      categoryKey: args.categoryKey,
      categoryName: categoryName(cat, locale),
      expected: { amount: args.expected },
      evidenceIds: [],
    };
  },
});

const proposeTargetTool = defineTool({
  name: "propose_target",
  description:
    "Prepare a confirmation card to create a budget target: weekly_allowance, category_cap (requires categoryKey and amount), goal_boost (requires amount), or bill_review. Nothing is saved until confirmed.",
  schema: z
    .strictObject({
      kind: z.enum(["weekly_allowance", "category_cap", "goal_boost", "bill_review"]),
      categoryKey: z.string().optional(),
      amount: egp.optional(),
    })
    .superRefine((t, c) => {
      if (t.kind !== "bill_review" && t.amount === undefined) {
        c.addIssue({ code: "custom", path: ["amount"], message: "amount in EGP is required for this target kind" });
      }
      if (t.kind === "category_cap" && t.categoryKey === undefined) {
        c.addIssue({ code: "custom", path: ["categoryKey"], message: "categoryKey is required for category_cap" });
      }
    }),
  parameters: {
    type: "object",
    properties: {
      kind: { type: "string", enum: ["weekly_allowance", "category_cap", "goal_boost", "bill_review"] },
      categoryKey: { type: "string", description: "Expense category key (required for category_cap)." },
      amount: { type: "number", description: "Limit or boost amount in EGP (required unless kind is bill_review)." },
    },
    required: ["kind"],
  },
  async run(ctx, args) {
    const locale = ctx.locale ?? "ar";
    const cat = args.categoryKey ? (await getCategories(ctx.db, ctx.userId)).find((c) => c.key === args.categoryKey) : undefined;
    if ((args.kind === "category_cap" || args.categoryKey) && (!cat || cat.kind !== "expense")) return { error: "Unknown expense category.", evidenceIds: [] };
    const targetAmount = args.kind === "bill_review" ? null : (args.amount ?? null);
    proposePlanAction(ctx, {
      kind: "create_target",
      targetKind: args.kind,
      categoryKey: cat ? cat.key : null,
      amount: targetAmount,
    });
    return {
      kind: args.kind,
      categoryKey: cat ? cat.key : null,
      categoryName: cat ? categoryName(cat, locale) : null,
      targetAmount: targetAmount !== null ? { amount: targetAmount } : null,
      evidenceIds: [],
    };
  },
});

const proposeGoalDropTool = defineTool({
  name: "propose_goal_drop",
  description:
    "Prepare a confirmation card to delete one savings goal (identify by goalId from list_goals or unique goal name). Nothing is deleted until the user confirms.",
  schema: z
    .strictObject({
      goalId: z.number().int().positive().optional(),
      name: z.string().trim().min(1).max(60).optional(),
    })
    .refine((b) => b.goalId !== undefined || b.name !== undefined, "Provide goalId or name"),
  parameters: {
    type: "object",
    properties: {
      goalId: { type: "integer", description: "Goal id from list_goals." },
      name: { type: "string", description: "Goal name to delete." },
    },
  },
  async run(ctx, args) {
    const goals = await listGoals(ctx.db, ctx.userId);
    let existing = args.goalId !== undefined ? goals.find((g) => g.id === args.goalId) : undefined;
    if (args.goalId === undefined && !existing && args.name) {
      const folded = foldText(args.name);
      const exact = goals.filter((g) => foldText(g.name) === folded);
      if (exact.length > 1) return { error: "Multiple matching goals. Specify an id.", evidenceIds: [] };
      if (exact.length === 1) existing = exact[0];
    }
    if (!existing) {
      return { error: "Could not find the goal to drop. Call list_goals first.", evidenceIds: [] };
    }
    proposePlanAction(ctx, {
      kind: "delete_goal",
      goalId: existing.id,
      previous: existing,
      name: existing.name,
      target: existing.target,
      saved: existing.saved,
    });
    return {
      goalId: existing.id,
      name: clip(existing.name, 60),
      target: { amount: existing.target },
      saved: { amount: existing.saved },
      evidenceIds: [],
    };
  },
});

const proposeFixedItemDropTool = defineTool({
  name: "propose_fixed_item_drop",
  description:
    "Prepare a confirmation card to delete one recurring fixed monthly bill (identify by fixedItemId from get_settings_overview or unique name). Nothing is deleted until the user confirms.",
  schema: z
    .strictObject({
      fixedItemId: z.number().int().positive().optional(),
      name: z.string().trim().min(1).max(60).optional(),
    })
    .refine((b) => b.fixedItemId !== undefined || b.name !== undefined, "Provide fixedItemId or name"),
  parameters: {
    type: "object",
    properties: {
      fixedItemId: { type: "integer", description: "Fixed item id from get_settings_overview." },
      name: { type: "string", description: "Fixed bill name to remove." },
    },
  },
  async run(ctx, args) {
    const locale = ctx.locale ?? "ar";
    const items = await listFixedItems(ctx.db, ctx.userId);
    let existing = args.fixedItemId !== undefined ? items.find((f) => f.id === args.fixedItemId) : undefined;
    if (args.fixedItemId === undefined && !existing && args.name) {
      const folded = foldText(args.name);
      const exact = items.filter((f) => foldText(f.name) === folded);
      if (exact.length > 1) return { error: "Multiple matching fixed items. Specify an id.", evidenceIds: [] };
      if (exact.length === 1) existing = exact[0];
    }
    if (!existing) {
      return { error: "Could not find the fixed item to drop. Call get_settings_overview first.", evidenceIds: [] };
    }
    const cat = (await getCategories(ctx.db, ctx.userId)).find((c) => c.id === existing.categoryId);
    proposePlanAction(ctx, {
      kind: "delete_fixed_item",
      fixedItemId: existing.id,
      previous: existing,
      name: existing.name,
      categoryKey: cat?.key ?? null,
      expected: existing.expectedAmount,
    });
    return {
      fixedItemId: existing.id,
      name: clip(existing.name, 60),
      categoryKey: cat?.key ?? null,
      categoryName: cat ? categoryName(cat, locale) : null,
      expected: { amount: existing.expectedAmount },
      evidenceIds: [],
    };
  },
});

const proposeTargetDropTool = defineTool({
  name: "propose_target_drop",
  description:
    "Prepare a confirmation card to delete one active budget target by its targetId (from get_settings_overview). Nothing is deleted until the user confirms.",
  schema: z.strictObject({ targetId: z.number().int().positive() }),
  parameters: {
    type: "object",
    properties: { targetId: { type: "integer", description: "Target id from get_settings_overview." } },
    required: ["targetId"],
  },
  async run(ctx, { targetId }) {
    const locale = ctx.locale ?? "ar";
    const existing = (await listTargets(ctx.db, ctx.userId)).find((t) => t.id === targetId);
    if (!existing) {
      return { error: "Budget target not found. Call get_settings_overview first.", evidenceIds: [] };
    }
    const cat = existing.categoryId !== null ? (await getCategories(ctx.db, ctx.userId)).find((c) => c.id === existing.categoryId) : undefined;
    proposePlanAction(ctx, {
      kind: "delete_target",
      targetId: existing.id,
      previous: existing,
      targetKind: existing.kind,
      categoryKey: cat?.key ?? null,
      amount: existing.amount,
    });
    return {
      targetId: existing.id,
      kind: existing.kind,
      categoryKey: cat?.key ?? null,
      categoryName: cat ? categoryName(cat, locale) : null,
      targetAmount: existing.amount !== null ? { amount: existing.amount } : null,
      evidenceIds: [],
    };
  },
});

const proposeFindingActionTool = defineTool({
  name: "propose_finding_action",
  description:
    "Prepare a confirmation card to apply, dismiss, snooze, or mark not_helpful an active Pattern Coach finding (get findingKey from get_findings first). When decision is 'apply', weekly_allowance/category_cap/goal_boost require amount in EGP. Nothing is applied until confirmed.",
  schema: z.strictObject({
    findingKey: z.string().trim().min(1).max(200),
    decision: z.enum(["apply", "dismiss", "snooze", "not_helpful"]),
    targetKind: z.enum(["weekly_allowance", "category_cap", "goal_boost", "bill_review"]).optional(),
    categoryKey: z.string().optional(),
    amount: egp.optional(),
  }),
  parameters: {
    type: "object",
    properties: {
      findingKey: { type: "string", description: "The finding key from get_findings." },
      decision: { type: "string", enum: ["apply", "dismiss", "snooze", "not_helpful"] },
      targetKind: { type: "string", enum: ["weekly_allowance", "category_cap", "goal_boost", "bill_review"], description: "Target type when decision is 'apply'." },
      categoryKey: { type: "string", description: "Expense category key when targetKind is category_cap." },
      amount: { type: "number", description: "Target amount in EGP when decision is 'apply' (not needed for bill_review)." },
    },
    required: ["findingKey", "decision"],
  },
  async run(ctx, args) {
    const locale = ctx.locale ?? "ar";
    const findingsRes = await getFindings(ctx.db, ctx.userId, ctx.today);
    const match = findingsRes.findings.find((f) => f.key === args.findingKey);
    if (!match) {
      return { error: "Finding not currently active. Call get_findings first.", evidenceIds: [] };
    }
    const subject = (match.key.split(":")[1] ?? "").slice(0, 60);
    const mappedAction = args.decision === "apply" ? "accept" : args.decision;

    if (args.decision !== "apply") {
      proposePlanAction(ctx, {
        kind: "finding_action",
        findingKey: match.key,
        action: mappedAction,
        findingType: match.type,
        subject,
      });
      return {
        findingKey: match.key,
        decision: args.decision,
        targetKind: null,
        targetAmount: null,
        evidenceIds: evidence(match.evidenceIds),
      };
    }

    const cats = await getCategories(ctx.db, ctx.userId);
    const snapshot = await buildSnapshot(ctx.db, ctx.userId, ctx.today);
    const weeklySuggestion = safeToSpend(snapshot).safePerDay * 7;
    let cat = args.categoryKey ? cats.find((c) => c.key === args.categoryKey && c.kind === "expense") : undefined;
    if (!cat && (args.targetKind === "category_cap" || args.targetKind === undefined)) {
      cat = cats.find((c) => c.key === subject && c.kind === "expense");
    }
    const isFixedDriftReview = match.type === "FixedDrift" && match.card === "review";
    const defaultTargetKind: TargetKind =
      match.type === "PriceIncrease" || match.type === "CommitmentRatio" || isFixedDriftReview
        ? "bill_review"
        : match.type === "CategoryTrend"
          ? (cat ? "category_cap" : "weekly_allowance")
          : match.type === "FixedDrift"
            ? (cat ? "category_cap" : "bill_review")
            : "weekly_allowance";
    const targetKind: TargetKind = args.targetKind ?? defaultTargetKind;
    if (targetKind === "category_cap" && !cat) {
      return { error: "categoryKey is required when applying a category_cap target.", evidenceIds: [] };
    }
    let suggested: number | null = null;
    if (targetKind === "category_cap") {
      suggested = match.type === "FixedDrift"
        ? (match.metrics.earliest ?? null)
        : (match.metrics.median ?? null);
    } else if (targetKind === "weekly_allowance") {
      suggested = weeklySuggestion > 0 ? weeklySuggestion : null;
    }
    const targetAmount = targetKind === "bill_review" ? null : (args.amount ?? suggested);
    if (targetKind !== "bill_review" && targetAmount === null) {
      return { error: "Provide an amount in EGP to apply this target.", evidenceIds: [] };
    }

    proposePlanAction(ctx, {
      kind: "finding_action",
      findingKey: match.key,
      action: "accept",
      findingType: match.type,
      subject,
      targetKind,
      ...(cat ? { categoryId: cat.id, categoryKey: cat.key } : { categoryKey: null }),
      amount: targetAmount,
    });
    return {
      findingKey: match.key,
      decision: args.decision,
      targetKind,
      categoryKey: cat?.key ?? null,
      categoryName: cat ? categoryName(cat, locale) : null,
      targetAmount: targetAmount !== null ? { amount: targetAmount } : null,
      evidenceIds: evidence(match.evidenceIds),
    };
  },
});


export const planTools: readonly AgentTool[] = [
  proposeGoalTool,
  proposeGoalDropTool,
  proposeFixedItemTool,
  proposeFixedItemDropTool,
  proposeTargetTool,
  proposeTargetDropTool,
  proposeFindingActionTool,
];
