"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PlanAction, TargetKind } from "@/lib/plan-action";
import type { CategoryOption } from "@/lib/category-options";
import { catName } from "@/lib/category-options";
import type { Dict, Lang } from "@/lib/i18n";
import { localDigits } from "@/lib/i18n";
import { confirmReviewedAction, reviewedActionKey } from "@/lib/reviewed-action";
import { formatMoney } from "@masroof/domain/money";
import { useAppDispatch } from "@/store";
import { apiSlice } from "@/store/api";

type Row = [string, string];

function targetLabel(kind: TargetKind, t: Dict): string {
  switch (kind) {
    case "weekly_allowance": return t.targetWeekly;
    case "category_cap": return t.acceptCap.replace("{category}", "").trim();
    case "goal_boost": return t.targetGoalBoost;
    case "bill_review": return t.targetBill;
  }
}

function title(action: PlanAction, t: Dict): string {
  switch (action.kind) {
    case "create_goal": return t.actionCreateGoalTitle;
    case "update_goal": return t.actionUpdateGoalTitle;
    case "delete_goal": return t.actionDeleteGoalTitle;
    case "upsert_fixed_item": return t.actionFixedItemTitle;
    case "delete_fixed_item": return t.actionDeleteFixedTitle;
    case "create_target": return t.actionTargetTitle;
    case "delete_target": return t.actionDeleteTargetTitle;
    case "finding_action": return t.actionFindingTitle;
  }
}

function completion(action: PlanAction, t: Dict): [string, string, string] {
  switch (action.kind) {
    case "create_goal":
    case "update_goal": return [t.actionDoneGoal, "/goals", t.actionViewGoals];
    case "delete_goal": return [t.actionDoneGoalDeleted, "/goals", t.actionViewGoals];
    case "upsert_fixed_item": return [t.actionDoneFixed, "/channels?view=fixed", t.actionViewSetup];
    case "delete_fixed_item": return [t.actionDoneFixedDeleted, "/channels?view=fixed", t.actionViewSetup];
    case "create_target": return [t.actionDoneTarget, "/insights", t.actionViewInsights];
    case "delete_target": return [t.actionDoneTargetDeleted, "/insights", t.actionViewInsights];
    case "finding_action": return [t.actionDoneFinding, "/insights", t.actionViewInsights];
  }
}

const sameId = (left: unknown, right: unknown) =>
  typeof left === "number" && Number.isInteger(left) && left > 0 && left === right;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object";

function hasGoalSnapshot(value: unknown, id: number): boolean {
  return isRecord(value) && sameId(value.id, id) && typeof value.name === "string" &&
    typeof value.target === "number" && typeof value.saved === "number" &&
    (value.deadline === null || typeof value.deadline === "string") &&
    typeof value.monthlyContribution === "number" &&
    (value.savingsChannelId === null || typeof value.savingsChannelId === "number") &&
    (value.savingsConvertedAt === null || typeof value.savingsConvertedAt === "number");
}

function hasFixedItemSnapshot(value: unknown, id: number): boolean {
  return isRecord(value) && sameId(value.id, id) && typeof value.name === "string" &&
    typeof value.categoryId === "number" && typeof value.expectedAmount === "number";
}

function hasTargetSnapshot(value: unknown, id: number): boolean {
  return isRecord(value) && sameId(value.id, id) && typeof value.findingKey === "string" &&
    typeof value.kind === "string" && (value.categoryId === null || typeof value.categoryId === "number") &&
    (value.amount === null || typeof value.amount === "number") &&
    typeof value.fromCycle === "string" && (value.createdOn === null || typeof value.createdOn === "string");
}

/** Older conversations can contain proposals without a server review token or live snapshot. */
export function canConfirmPlanAction(action: PlanAction): boolean {
  if (typeof action.previewToken !== "string" || !/^[a-f0-9]{64}$/.test(action.previewToken)) return false;
  if (action.kind === "update_goal" || action.kind === "delete_goal") {
    return Number.isInteger(action.goalId) && action.goalId > 0 && hasGoalSnapshot(action.previous, action.goalId);
  }
  if (action.kind === "upsert_fixed_item") {
    if (action.fixedItemId === undefined) return action.previous === null;
    return hasFixedItemSnapshot(action.previous, action.fixedItemId);
  }
  if (action.kind === "delete_fixed_item") return hasFixedItemSnapshot(action.previous, action.fixedItemId);
  if (action.kind === "delete_target") return hasTargetSnapshot(action.previous, action.targetId);
  return true;
}

/** Displays the exact server-reviewed proposal and submits it unchanged. */
export function PlanActionCard({ action, t, lang, categories, proposalId, initialStatus, onStatusChange, registerConfirm }: {
  action: PlanAction; t: Dict; lang: Lang; categories: CategoryOption[]; proposalId?: string;
  initialStatus?: "done" | "cancelled" | "undone";
  onStatusChange?: (status: "done" | "cancelled" | "undone") => void;
  registerConfirm?: (confirm: (() => void) | null) => void;
}) {
  const dispatch = useAppDispatch();
  const [status, setStatus] = useState<"open" | "saving" | "stale" | "done" | "cancelled" | "undone">(initialStatus ?? "open");
  const [error, setError] = useState(false);
  const busy = useRef(false);
  const requestId = useRef<string | null>(null);
  const ready = canConfirmPlanAction(action);
  useEffect(() => {
    registerConfirm?.(status === "open" && ready ? () => void confirm() : null);
    return () => registerConfirm?.(null);
  });

  async function confirm() {
    if (busy.current || status !== "open" || !ready) return;
    busy.current = true;
    setError(false);
    setStatus("saving");
    try {
      requestId.current ??= reviewedActionKey(proposalId, "plan");
      if (await confirmReviewedAction(action, requestId.current) === "stale") {
        setStatus("stale");
        return;
      }
      dispatch(apiSlice.util.invalidateTags(["Goals", "Settings", "Dashboard", "Insights", "Channels"]));
      setStatus("done");
      onStatusChange?.("done");
    } catch {
      setError(true);
      setStatus("open");
    } finally { busy.current = false; }
  }

  if (status === "cancelled" || status === "undone") return <p role="status" className="text-sm text-ink-2">{status === "cancelled" ? t.actionCancelled : t.actionRestored}</p>;
  if (status === "done") {
    const [message, href, label] = completion(action, t);
    return <div role="status" className="flex flex-wrap gap-3 text-sm">
      <span className="font-medium text-green">{message}</span>
      <Link href={href} className="font-bold text-blue underline">{label}</Link>
    </div>;
  }

  const money = (amount: number) => formatMoney(amount, lang);
  const category = (key: string | null | undefined, id?: number | null) => {
    const found = categories.find(c => key ? c.key === key : c.id === id);
    return found ? catName(found, lang) : key ?? (id ? localDigits(id, lang) : null);
  };
  const goalRows = (goal: { name: string; target: number; saved: number; deadline: string | null; monthlyContribution: number }): Row[] => [
    [t.goalName, goal.name], [t.goalTarget, money(goal.target)], [t.goalSaved, money(goal.saved)],
    ...(goal.deadline ? [[t.goalDeadline, localDigits(goal.deadline, lang)] as Row] : []),
    [t.goalMonthly, money(goal.monthlyContribution)],
  ];
  const fixedRows = (name: string, amount: number, cat: string | null): Row[] => [
    [t.fixedName, name], [t.fixedExpected, money(amount)], ...(cat ? [[t.fixedCategory, cat] as Row] : []),
  ];
  const targetRows = (kind: TargetKind, amount: number | null | undefined, cat: string | null): Row[] => [
    [t.actionTargetKindLabel, targetLabel(kind, t)],
    ...(cat ? [[t.category, cat] as Row] : []),
    ...(amount != null ? [[t.acceptAmount, money(amount)] as Row] : []),
  ];
  let before: Row[] | null = null;
  let after: Row[] = [];
  switch (action.kind) {
    case "create_goal": after = goalRows(action); break;
    case "update_goal":
      if (action.previous) before = goalRows(action.previous);
      after = goalRows(action); break;
    case "delete_goal":
      if (action.previous) before = goalRows(action.previous);
      else before = [[t.goalName, action.name], [t.goalTarget, money(action.target)], [t.goalSaved, money(action.saved)]];
      break;
    case "upsert_fixed_item":
      if (action.previous) before = fixedRows(action.previous.name, action.previous.expectedAmount, category(null, action.previous.categoryId));
      after = fixedRows(action.name, action.expected, category(action.categoryKey)); break;
    case "delete_fixed_item":
      before = fixedRows(action.name, action.expected, category(action.categoryKey, action.previous?.categoryId)); break;
    case "create_target":
      after = targetRows(action.targetKind, action.amount, category(action.categoryKey)); break;
    case "delete_target":
      before = targetRows(action.targetKind, action.amount, category(action.categoryKey, action.previous?.categoryId)); break;
    case "finding_action":
      after = [[t.actionFindingActionLabel, {
        accept: t.actAccept, dismiss: t.actDismiss, snooze: t.actSnooze, not_helpful: t.actNotHelpful,
      }[action.action]], ...(action.categoryKey ? [[t.category, category(action.categoryKey, action.categoryId) ?? action.categoryKey] as Row] : []),
      ...(action.action === "accept" && action.targetKind ? targetRows(action.targetKind, action.amount, null) : [])];
      break;
  }
  const destructive = action.kind === "delete_goal" || action.kind === "delete_fixed_item" || action.kind === "delete_target";
  const rows = (items: Row[]) => <dl className="space-y-2 rounded-md border border-dashed border-rule bg-paper-2/60 p-3 text-sm">
    {items.map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-2">
      <dt className="text-ink-2">{label}</dt><dd dir="auto" className="font-semibold text-ink">{value}</dd>
    </div>)}
  </dl>;
  return <div className="torn paper-stock max-w-xl px-4 pt-4 pb-7 shadow-[var(--shadow-2)] sm:px-5">
    <section className="space-y-4" aria-label={title(action, t)}>
      <h2 className="kicker">{title(action, t)}</h2>
      {before && <div className="space-y-2"><h3 className="text-sm font-semibold">{t.tryBefore}</h3>{rows(before)}</div>}
      {after.length > 0 && <div className="space-y-2">{before && <h3 className="text-sm font-semibold">{t.tryAfter}</h3>}{rows(after)}</div>}
      {action.kind === "finding_action" && !action.categoryKey && action.subject &&
        <p dir="auto" className="text-sm font-medium text-ink">{action.subject}</p>}
      {destructive && <p className="text-xs text-ink-2">{t.actionPermanentDeleteNote}</p>}
      {(status === "stale" || !ready) && <p role="alert" className="text-sm text-destructive">{t.debtProposalChanged}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{t.debtProposalUncertain}</p>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row">
        <Button type="button" variant="outline" disabled={status === "saving"} onClick={() => {
          setStatus("cancelled"); onStatusChange?.("cancelled");
        }}>{t.cancel}</Button>
        <Button type="button" variant={destructive ? "destructive" : "default"} disabled={status !== "open" || !ready}
          aria-busy={status === "saving"} onClick={() => void confirm()}>
          {destructive ? <Trash2Icon aria-hidden /> : <CheckIcon aria-hidden />}{status === "saving" ? t.actionApplying : t.actionConfirmApply}
        </Button>
      </div>
    </section>
  </div>;
}
