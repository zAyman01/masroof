"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckIcon, Trash2Icon, Undo2Icon } from "lucide-react";
import { toast } from "sonner";
import { Stamp } from "@/components/motion/Stamp";
import { CategoryPicker } from "@/components/CategoryPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { AgentAction, TargetKind } from "@/lib/actions";
import type { GameyaAction } from "@/lib/gameya-action";
import { memoryConfirmation } from "@/lib/memory-action";
import { apiFetch } from "@/lib/api";
import { catName, type CategoryOption } from "@/lib/category-options";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import { localDigits, shortDate, type Dict, type Lang } from "@/lib/i18n";
import { applyLang, writeLangCookie } from "@/lib/lang-client";
import { formatMoney } from "@masroof/domain/money";
import { normalizeDigits } from "@masroof/domain/text";
import { useAppDispatch, setLang } from "@/store";
import { apiSlice, useRestoreEntryMutation } from "@/store/api";
import { FinancialActionCard } from "@/components/ask/FinancialActionCard";
import { InstallmentActionCard } from "@/components/ask/InstallmentActionCard";
import { InstallmentPaymentCard } from "@/components/ask/InstallmentPaymentCard";
import { InstallmentLifecycleCard } from "@/components/ask/InstallmentLifecycleCard";
import { GameyaActionCard } from "@/components/ask/GameyaActionCard";
import { ChannelChangeCard } from "@/components/ask/ChannelChangeCard";

type CardStatus = "open" | "applying" | "done" | "undone" | "cancelled";

function nextDay(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

const isZero = (s: string) => /^[0٠]*([.٫][0٠]*)?$/.test(s.trim());
const egpOut = (s: string): string | number => (isZero(s) ? 0 : piastersToEgpText(egpTextToPiasters(s) ?? 0));

function targetKindLabel(kind: TargetKind, t: Dict): string {
  switch (kind) {
    case "weekly_allowance":
      return t.targetWeekly;
    case "category_cap":
      return t.acceptCap.replace("{category}", "");
    case "goal_boost":
      return t.targetGoalBoost;
    case "bill_review":
      return t.targetBill;
  }
}

function findingActionLabel(action: "accept" | "dismiss" | "snooze" | "not_helpful", t: Dict): string {
  switch (action) {
    case "accept":
      return t.actAccept;
    case "dismiss":
      return t.actDismiss;
    case "snooze":
      return t.actSnooze;
    case "not_helpful":
      return t.actNotHelpful;
  }
}

function titleFor(action: StandardAction, t: Dict): string {
  switch (action.kind) {
    case "memory_save": return t.memoryAdd;
    case "memory_update": return t.memoryEdit;
    case "memory_delete": return t.delete;
    case "memory_clear": return t.memoryClear;
    case "create_goal":
      return t.actionCreateGoalTitle;
    case "update_goal":
      return t.actionUpdateGoalTitle;
    case "delete_goal":
      return t.actionDeleteGoalTitle;
    case "upsert_fixed_item":
      return t.actionFixedItemTitle;
    case "delete_fixed_item":
      return t.actionDeleteFixedTitle;
    case "create_target":
      return t.actionTargetTitle;
    case "delete_target":
      return t.actionDeleteTargetTitle;
    case "update_profile":
      return t.actionProfileTitle;
    case "delete_entry":
      return t.actionDeleteEntryTitle;
    case "edit_entry":
      return t.actionEditEntryTitle;
    case "finding_action":
      return t.actionFindingTitle;
  }
}

function doneCopy(action: StandardAction, t: Dict): { text: string; href: string; linkLabel: string } {
  switch (action.kind) {
    case "memory_save":
    case "memory_update":
    case "memory_delete":
    case "memory_clear":
      return { text: t.memoryActionDone, href: "/settings", linkLabel: t.memoryTitle };
    case "create_goal":
    case "update_goal":
      return { text: t.actionDoneGoal, href: "/goals", linkLabel: t.actionViewGoals };
    case "delete_goal":
      return { text: t.actionDoneGoalDeleted, href: "/goals", linkLabel: t.actionViewGoals };
    case "upsert_fixed_item":
    case "update_profile":
      return {
        text: action.kind === "upsert_fixed_item" ? t.actionDoneFixed : t.actionDoneProfile,
        href: action.kind === "upsert_fixed_item" ? "/channels?view=fixed" : "/settings",
        linkLabel: t.actionViewSetup,
      };
    case "delete_fixed_item":
      return { text: t.actionDoneFixedDeleted, href: "/channels?view=fixed", linkLabel: t.actionViewSetup };
    case "create_target":
      return { text: t.actionDoneTarget, href: "/insights", linkLabel: t.actionViewInsights };
    case "delete_target":
      return { text: t.actionDoneTargetDeleted, href: "/insights", linkLabel: t.actionViewInsights };
    case "finding_action":
      return { text: t.actionDoneFinding, href: "/insights", linkLabel: t.actionViewInsights };
    case "delete_entry":
      return { text: t.actionDoneDeleted, href: "/ledger", linkLabel: t.viewAllRecords };
    case "edit_entry":
      return { text: t.actionDoneEdited, href: `/ledger#txn-${action.entryId}`, linkLabel: t.viewAllRecords };
  }
}

function isDestructiveAction(action: AgentAction): boolean {
  return (
    action.kind === "memory_delete" ||
    action.kind === "memory_clear" ||
    action.kind === "delete_entry" ||
    action.kind === "delete_goal" ||
    action.kind === "delete_fixed_item" ||
    action.kind === "delete_target"
  );
}

/**
 * Editable one-tap confirmation card for assistant-proposed actions (entries, goals, fixed bills,
 * budget targets, profile updates, and coach findings). Nothing is persisted until Confirm.
 */
type ActionCardProps = {
  action: AgentAction;
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  today: string;
  proposalId?: string;
  initialStatus?: "done" | "cancelled" | "undone";
  onStatusChange?: (status: "done" | "cancelled" | "undone") => void;
  registerConfirm?: (confirm: (() => void) | null) => void;
};

export function ActionCard(props: ActionCardProps) {
  if (props.action.kind === "change_spending_channels") {
    return <ChannelChangeCard {...props} action={props.action} />;
  }
  if (props.action.kind === "create_gameya" || props.action.kind === "record_gameya_payout" || props.action.kind === "complete_gameya_payout") {
    return <GameyaActionCard {...props} action={props.action} />;
  }
  if (props.action.kind === "settle_installment_plan" || props.action.kind === "cancel_installment_plan" || props.action.kind === "restore_installment_plan") {
    return <InstallmentLifecycleCard {...props} action={props.action} />;
  }
  if (props.action.kind === "pay_installment" || props.action.kind === "link_installment_expense") {
    return <InstallmentPaymentCard {...props} action={props.action} />;
  }
  if (props.action.kind === "create_installment_plan" || props.action.kind === "update_installment_plan") {
    return <InstallmentActionCard {...props} action={props.action} />;
  }
  if (props.action.kind === "create_debt" || props.action.kind === "pay_debt") {
    return <FinancialActionCard {...props} action={props.action} />;
  }
  return <StandardActionCard {...props} action={props.action} />;
}

type StandardAction = Exclude<AgentAction, GameyaAction | { kind: "change_spending_channels" | "create_debt" | "pay_debt" | "create_installment_plan" | "update_installment_plan" | "pay_installment" | "link_installment_expense" | "settle_installment_plan" | "cancel_installment_plan" | "restore_installment_plan" }>;

function StandardActionCard({
  action,
  t,
  lang,
  categories,
  today,
  initialStatus,
  onStatusChange,
  registerConfirm,
}: {
  action: StandardAction;
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  today: string;
  initialStatus?: "done" | "cancelled" | "undone";
  onStatusChange?: (status: "done" | "cancelled" | "undone") => void;
  registerConfirm?: (confirm: (() => void) | null) => void;
}) {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const ids = useId();
  const [status, setStatus] = useState<CardStatus>(() => initialStatus ?? "open");
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const goalRequestKey = useRef<string | null>(null);
  const undoing = useRef(false);
  const [restoreEntry] = useRestoreEntryMutation();

  const [memoryText, setMemoryText] = useState(action.kind === "memory_save" || action.kind === "memory_update" ? action.text : "");

  // Goal state
  const [goalName, setGoalName] = useState(action.kind === "create_goal" || action.kind === "update_goal" ? action.name : "");
  const [goalTarget, setGoalTarget] = useState(action.kind === "create_goal" || action.kind === "update_goal" ? piastersToEgpText(action.target) : "");
  const [goalSaved, setGoalSaved] = useState(
    action.kind === "create_goal" || action.kind === "update_goal" ? (action.saved > 0 ? piastersToEgpText(action.saved) : "0") : "0",
  );
  const [goalDeadline, setGoalDeadline] = useState(
    action.kind === "create_goal" ? action.deadline : action.kind === "update_goal" ? (action.deadline ?? "") : "",
  );
  const [goalMonthly, setGoalMonthly] = useState(
    action.kind === "create_goal" || action.kind === "update_goal"
      ? action.monthlyContribution > 0
        ? piastersToEgpText(action.monthlyContribution)
        : "0"
      : "0",
  );

  // Fixed item state
  const fixedCats = categories.filter((c) => c.kind === "expense");
  const [fixedName, setFixedName] = useState(action.kind === "upsert_fixed_item" ? action.name : "");
  const [fixedCat, setFixedCat] = useState(action.kind === "upsert_fixed_item" ? action.categoryKey : (fixedCats[0]?.key ?? "rent"));
  const [fixedExpected, setFixedExpected] = useState(action.kind === "upsert_fixed_item" ? piastersToEgpText(action.expected) : "");

  // Target state
  const expenseCats = categories.filter((c) => c.kind === "expense");
  const [targetCat, setTargetCat] = useState(
    action.kind === "create_target" ? (action.categoryKey ?? expenseCats[0]?.key ?? "groceries") : "groceries",
  );
  const [targetAmount, setTargetAmount] = useState(
    action.kind === "create_target" && action.amount !== null ? piastersToEgpText(action.amount) : "",
  );

  // Profile state
  const [profName, setProfName] = useState(action.kind === "update_profile" && action.name !== undefined ? action.name : "");
  const [profSalary, setProfSalary] = useState(
    action.kind === "update_profile" && action.salary !== undefined ? piastersToEgpText(action.salary) || "0" : "",
  );
  const [profPayDay, setProfPayDay] = useState(
    action.kind === "update_profile" && action.payDay !== undefined ? String(action.payDay) : "",
  );
  const [profLang, setProfLang] = useState<Lang>(
    action.kind === "update_profile" && action.language !== undefined ? action.language : lang,
  );

  // Edit entry state
  const [entryAmount, setEntryAmount] = useState(action.kind === "edit_entry" ? piastersToEgpText(action.amount) : "");
  const [entryType, setEntryType] = useState<"expense" | "income">(action.kind === "edit_entry" ? action.type : "expense");
  const [entryCat, setEntryCat] = useState(action.kind === "edit_entry" ? action.categoryKey : (expenseCats[0]?.key ?? "other"));
  const [entryDate, setEntryDate] = useState(action.kind === "edit_entry" ? action.date : today);
  const [entryMerchant, setEntryMerchant] = useState(action.kind === "edit_entry" ? action.merchantNorm : "");
  const [entryNote, setEntryNote] = useState(action.kind === "edit_entry" ? action.note : "");

  // Finding action state
  const [findingAmount, setFindingAmount] = useState(
    action.kind === "finding_action" && action.amount != null ? piastersToEgpText(action.amount) : "",
  );

  function changeEntryType(nextType: "expense" | "income") {
    setEntryType(nextType);
    const valid = categories.some((c) => c.key === entryCat && c.kind === nextType);
    if (!valid) {
      const fallback =
        categories.find((c) => c.kind === nextType && (nextType === "income" ? c.key === "salary" : c.key === "other")) ??
        categories.find((c) => c.kind === nextType);
      if (fallback) setEntryCat(fallback.key);
    }
  }

  async function confirm() {
    if (inFlight.current || status !== "open") return;
    setError(null);

    let url = "";
    let method: "POST" | "PATCH" | "DELETE" = "POST";
    let body: Record<string, unknown> | undefined;
    let languageChangedTo: Lang | null = null;

    if (action.kind === "create_goal" || action.kind === "update_goal") {
      const name = goalName.trim();
      const tP = egpTextToPiasters(goalTarget);
      const sP = isZero(goalSaved) ? 0 : egpTextToPiasters(goalSaved);
      const mP = isZero(goalMonthly) ? 0 : egpTextToPiasters(goalMonthly);
      if (!name) return setError(t.goalErrName);
      if (tP === null) return setError(t.goalErrTarget);
      if (sP === null || sP > tP) return setError(t.goalErrSaved);
      if (mP === null) return setError(t.errAmount);
      if (action.kind === "create_goal" && (!goalDeadline || goalDeadline <= today)) {
        return setError(t.goalErrDeadline);
      }
      if (action.kind === "update_goal" && goalDeadline && goalDeadline !== action.deadline && goalDeadline <= today) {
        return setError(t.goalErrDeadline);
      }

      if (action.kind === "create_goal") {
        url = "/api/goals";
        method = "POST";
        body = {
          name,
          target: egpOut(goalTarget),
          saved: egpOut(goalSaved),
          deadline: goalDeadline,
          monthlyContribution: egpOut(goalMonthly),
        };
      } else {
        url = `/api/goals/${action.goalId}`;
        method = "PATCH";
        body = {
          name,
          target: egpOut(goalTarget),
          saved: egpOut(goalSaved),
          deadline: goalDeadline || null,
          monthlyContribution: egpOut(goalMonthly),
        };
      }
    } else if (action.kind === "upsert_fixed_item") {
      if (!fixedName.trim()) return setError(t.errFixedItem);
      if (egpTextToPiasters(fixedExpected) === null) return setError(t.errAmount);
      url = "/api/settings/fixed-items";
      method = "POST";
      body = {
        ...(action.fixedItemId !== undefined ? { id: action.fixedItemId } : {}),
        name: fixedName.trim(),
        categoryKey: fixedCat,
        expected: egpOut(fixedExpected),
      };
    } else if (action.kind === "create_target") {
      if (action.targetKind !== "bill_review" && egpTextToPiasters(targetAmount) === null) {
        return setError(t.errAmount);
      }
      url = "/api/targets";
      method = "POST";
      body = {
        kind: action.targetKind,
        ...(action.targetKind === "category_cap" ? { categoryKey: targetCat } : {}),
        ...(action.targetKind !== "bill_review" ? { amount: egpOut(targetAmount) } : {}),
      };
    } else if (action.kind === "update_profile") {
      const patch: Record<string, unknown> = {};
      if (action.name !== undefined || profName.trim()) {
        if (!profName.trim()) return setError(t.errName);
        patch.name = profName.trim();
      }
      if (action.salary !== undefined || profSalary.trim()) {
        if (!isZero(profSalary) && egpTextToPiasters(profSalary) === null) return setError(t.errSalary);
        patch.salary = egpOut(profSalary);
      }
      if (action.payDay !== undefined || profPayDay.trim()) {
        const day = Number(normalizeDigits(profPayDay.trim()));
        if (!Number.isInteger(day) || day < 1 || day > 31) return setError(t.errPayDay);
        patch.payDay = day;
      }
      if (action.language !== undefined) {
        patch.language = profLang;
        if (profLang !== lang) languageChangedTo = profLang;
      }
      url = "/api/settings/profile";
      method = "PATCH";
      body = patch;
    } else if (action.kind === "delete_entry") {
      url = `/api/entries/${action.entryId}`;
      method = "DELETE";
    } else if (action.kind === "edit_entry") {
      if (egpTextToPiasters(entryAmount) === null) return setError(t.errAmount);
      if (!entryDate || entryDate > today) return setError(t.flagDateOutOfRange);
      url = `/api/entries/${action.entryId}`;
      method = "PATCH";
      body = {
        amount: egpOut(entryAmount),
        type: entryType,
        categoryKey: entryCat,
        date: entryDate,
        merchantNorm: entryMerchant.trim(),
        note: entryNote.trim(),
      };
    } else if (action.kind === "delete_goal") {
      url = `/api/goals/${action.goalId}`;
      method = "DELETE";
    } else if (action.kind === "delete_fixed_item") {
      url = `/api/settings/fixed-items/${action.fixedItemId}`;
      method = "DELETE";
    } else if (action.kind === "delete_target") {
      url = `/api/targets/${action.targetId}`;
      method = "DELETE";
    } else if (action.kind === "memory_save" || action.kind === "memory_update" || action.kind === "memory_delete" || action.kind === "memory_clear") {
      const confirmation = memoryConfirmation(action, memoryText);
      if (!confirmation) return setError(t.errSaveFailed);
      url = "/api/settings/memory/confirm";
      method = "POST";
      body = confirmation;
    } else if (action.kind === "finding_action") {
      if (action.action === "accept" && action.targetKind && action.targetKind !== "bill_review") {
        if (egpTextToPiasters(findingAmount) === null) return setError(t.errAmount);
      }
      url = "/api/findings";
      method = "POST";
      body = {
        key: action.findingKey,
        action: action.action,
        ...(action.action === "accept" && action.targetKind
          ? {
              target: {
                kind: action.targetKind,
                ...(action.categoryId !== undefined ? { categoryId: action.categoryId } : {}),
                ...(action.targetKind !== "bill_review" ? { amount: egpOut(findingAmount) } : {}),
              },
            }
          : {}),
      };
    }

    inFlight.current = true;
    setStatus("applying");
    try {
      const res = await apiFetch(url, {
        method,
        ...(body ? { headers: {
          "content-type": "application/json",
          ...(action.kind === "create_goal" ? { "Idempotency-Key": goalRequestKey.current ?? (goalRequestKey.current = crypto.randomUUID()) } : {}),
        }, body: JSON.stringify(body) } : {}),
      });
      if (res.status === 409 && !action.kind.startsWith("memory_")) {
        router.push("/setup");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      setStatus("done");
      onStatusChange?.("done");
      registerConfirm?.(null);
      if (languageChangedTo) {
        writeLangCookie(languageChangedTo);
        dispatch(setLang(languageChangedTo));
        applyLang(languageChangedTo);
      }
      // The card writes to a different endpoint per action kind, so there is no single mutation
      // hook: the tags it can touch are invalidated instead. A router.refresh() would not do
      // that in a static export - it re-reads a build-time payload that holds no user data.
      dispatch(apiSlice.util.invalidateTags(["Profile", "Settings", "Dashboard", "Insights", "Ledger", "Goals", "Channels", "Installments", "PersonalMemory"]));
    } catch {
      setError(t.actFailed);
      setStatus("open");
      inFlight.current = false;
    }
  }

  async function undoDelete() {
    if (action.kind !== "delete_entry" || undoing.current) return;
    undoing.current = true;
    try {
      // The mutation invalidates the Ledger tag, so the restored entry shows up again.
      await restoreEntry({ id: action.entryId }).unwrap();
      setStatus("undone");
      onStatusChange?.("undone");
    } catch {
      toast.error(t.restoreFailed);
      undoing.current = false;
    }
  }

  useEffect(() => {
    if (status === "open") {
      registerConfirm?.(() => {
        void confirm();
      });
    } else {
      registerConfirm?.(null);
    }
    return () => registerConfirm?.(null);
  });

  if (status === "cancelled") {
    return (
      <p role="status" className="text-sm text-ink-2">
        {t.actionCancelled}
      </p>
    );
  }

  if (status === "undone") {
    return (
      <p role="status" className="text-sm text-ink-2">
        {t.actionRestored}
      </p>
    );
  }

  if (status === "done") {
    const info = doneCopy(action, t);
    return (
      <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 py-1">
        <span aria-hidden>
          <Stamp rotate={-8} className="text-lg">
            {t.actionAppliedStamp}
          </Stamp>
        </span>
        <p className="text-sm font-medium text-green">{info.text}</p>
        {action.kind === "delete_entry" ? (
          <Button type="button" variant="ghost" size="sm" className="h-11" onClick={() => void undoDelete()}>
            <Undo2Icon className="rtl:-scale-x-100" aria-hidden />
            {t.undo}
          </Button>
        ) : (
          <Link
            href={info.href}
            className="text-sm font-bold text-blue underline decoration-margin/60 underline-offset-4 hover:decoration-2"
          >
            {info.linkLabel}
          </Link>
        )}
      </div>
    );
  }

  const busy = status === "applying";
  const destructive = isDestructiveAction(action);
  const fid = (k: string) => `${ids}-${k}`;
  const catLabel = (key: string | null | undefined) => {
    if (!key) return null;
    const cat = categories.find((c) => c.key === key);
    return cat ? catName(cat, lang) : key;
  };

  return (
    <div className="torn paper-stock max-w-xl px-4 pt-4 pb-7 shadow-[var(--shadow-2)] sm:px-5">
      <section aria-labelledby={fid("title")} className="space-y-4">
        <h2 id={fid("title")} className="kicker">
          {titleFor(action, t)}
        </h2>

        {(action.kind === "create_goal" || action.kind === "update_goal") && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={fid("gname")}>{t.goalName}</Label>
              <Input
                id={fid("gname")}
                className="h-11"
                placeholder={t.goalNamePlaceholder}
                maxLength={60}
                value={goalName}
                disabled={busy}
                onChange={(e) => setGoalName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={fid("gtarget")}>{t.goalTarget}</Label>
              <Input
                id={fid("gtarget")}
                className="num h-11"
                inputMode="decimal"
                placeholder={t.placeholderGoalTarget}
                value={goalTarget}
                disabled={busy}
                onChange={(e) => setGoalTarget(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={fid("gdate")}>{t.goalDeadline}</Label>
              <Input
                id={fid("gdate")}
                type="date"
                className="num h-11"
                min={nextDay(today)}
                value={goalDeadline}
                disabled={busy}
                onChange={(e) => setGoalDeadline(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={fid("gsaved")}>{t.goalSaved}</Label>
              <Input
                id={fid("gsaved")}
                className="num h-11"
                inputMode="decimal"
                placeholder={t.placeholderZero}
                value={goalSaved}
                disabled={busy}
                onChange={(e) => setGoalSaved(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={fid("gmonthly")}>{t.goalMonthly}</Label>
              <Input
                id={fid("gmonthly")}
                className="num h-11"
                inputMode="decimal"
                placeholder={t.placeholderGoalMonthly}
                value={goalMonthly}
                disabled={busy}
                onChange={(e) => setGoalMonthly(e.target.value)}
              />
            </div>
          </div>
        )}

        {action.kind === "upsert_fixed_item" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={fid("fname")}>{t.fixedName}</Label>
              <Input
                id={fid("fname")}
                className="h-11"
                placeholder={t.placeholderFixedName}
                maxLength={60}
                value={fixedName}
                disabled={busy}
                onChange={(e) => setFixedName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={fid("fcat")}>{t.fixedCategory}</Label>
              <CategoryPicker
                id={fid("fcat")}
                t={t}
                lang={lang}
                categories={categories}
                value={fixedCat}
                onChange={setFixedCat}
                kind="expense"
                nature="fixed"
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={fid("fexp")}>{t.fixedExpected}</Label>
              <Input
                id={fid("fexp")}
                className="num h-11"
                inputMode="decimal"
                placeholder={t.placeholderFixedExpected}
                value={fixedExpected}
                disabled={busy}
                onChange={(e) => setFixedExpected(e.target.value)}
              />
            </div>
          </div>
        )}

        {action.kind === "create_target" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <p className="text-xs text-ink-2">{t.actionTargetKindLabel}</p>
              <p className="font-semibold text-ink">{targetKindLabel(action.targetKind, t)}</p>
            </div>
            {action.targetKind === "category_cap" && (
              <div className="space-y-1.5">
                <Label htmlFor={fid("tcat")}>{t.category}</Label>
                <CategoryPicker
                  id={fid("tcat")}
                  t={t}
                  lang={lang}
                  categories={categories}
                  value={targetCat}
                  onChange={setTargetCat}
                  kind="expense"
                  nature="variable"
                  disabled={busy}
                />
              </div>
            )}
            {action.targetKind !== "bill_review" && (
              <div className={action.targetKind === "category_cap" ? "space-y-1.5" : "space-y-1.5 sm:col-span-2"}>
                <Label htmlFor={fid("tamt")}>{t.acceptAmount}</Label>
                <Input
                  id={fid("tamt")}
                  className="num h-11"
                  inputMode="decimal"
                  placeholder={t.placeholderTargetAmount}
                  value={targetAmount}
                  disabled={busy}
                  onChange={(e) => setTargetAmount(e.target.value)}
                />
              </div>
            )}
          </div>
        )}

        {action.kind === "update_profile" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {action.name !== undefined && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor={fid("pname")}>{t.name}</Label>
                <Input
                  id={fid("pname")}
                  className="h-11"
                  placeholder={t.placeholderName}
                  maxLength={60}
                  value={profName}
                  disabled={busy}
                  onChange={(e) => setProfName(e.target.value)}
                />
              </div>
            )}
            {action.salary !== undefined && (
              <div className="space-y-1.5">
                <Label htmlFor={fid("psal")}>{t.salary}</Label>
                <Input
                  id={fid("psal")}
                  className="num h-11"
                  inputMode="decimal"
                  placeholder={t.placeholderSalary}
                  value={profSalary}
                  disabled={busy}
                  onChange={(e) => setProfSalary(e.target.value)}
                />
              </div>
            )}
            {action.payDay !== undefined && (
              <div className="space-y-1.5">
                <Label htmlFor={fid("pday")}>{t.payDay}</Label>
                <Input
                  id={fid("pday")}
                  className="num h-11"
                  inputMode="numeric"
                  placeholder={t.placeholderPayDay}
                  value={profPayDay}
                  disabled={busy}
                  onChange={(e) => setProfPayDay(e.target.value)}
                />
              </div>
            )}
            {action.language !== undefined && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor={fid("plang")}>{t.language}</Label>
                <NativeSelect id={fid("plang")} value={profLang} disabled={busy} onChange={(e) => setProfLang(e.target.value as Lang)}>
                  <option value="ar">{t.languageAr}</option>
                  <option value="en">{t.languageEn}</option>
                </NativeSelect>
              </div>
            )}
          </div>
        )}

        {action.kind === "edit_entry" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={fid("eamt")}>{t.amount}</Label>
              <Input
                id={fid("eamt")}
                className="num h-11 font-semibold"
                inputMode="decimal"
                placeholder={t.placeholderAmount}
                value={entryAmount}
                disabled={busy}
                onChange={(e) => setEntryAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={fid("etype")}>{t.type}</Label>
              <NativeSelect
                id={fid("etype")}
                value={entryType}
                disabled={busy}
                onChange={(e) => changeEntryType(e.target.value as "expense" | "income")}
              >
                <option value="expense">{t.typeExpense}</option>
                <option value="income">{t.typeIncome}</option>
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={fid("ecat")}>{t.category}</Label>
              <CategoryPicker
                id={fid("ecat")}
                t={t}
                lang={lang}
                categories={categories}
                value={entryCat}
                onChange={setEntryCat}
                kind={entryType}
                nature="variable"
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={fid("edate")}>{t.date}</Label>
              <Input
                id={fid("edate")}
                type="date"
                className="num h-11"
                value={entryDate}
                max={today}
                disabled={busy}
                onChange={(e) => setEntryDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={fid("emerch")}>{t.actionMerchantLabel}</Label>
              <Input
                id={fid("emerch")}
                className="h-11"
                placeholder={t.placeholderMerchant}
                maxLength={60}
                value={entryMerchant}
                disabled={busy}
                onChange={(e) => setEntryMerchant(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={fid("enote")}>{t.note}</Label>
              <Input
                id={fid("enote")}
                className="h-11"
                placeholder={t.placeholderNote}
                maxLength={200}
                value={entryNote}
                disabled={busy}
                onChange={(e) => setEntryNote(e.target.value)}
              />
            </div>
          </div>
        )}

        {(action.kind === "memory_save" || action.kind === "memory_update") && (
          <div className="space-y-2">
            {action.kind === "memory_update" && <p dir="auto" className="text-sm text-ink-2">{action.oldText}</p>}
            <Label htmlFor={fid("memory")}>{t.memoryLabel}</Label>
            <textarea id={fid("memory")} dir="auto" maxLength={500} value={memoryText} disabled={busy}
              className="block min-h-20 w-full rounded-lg border border-rule bg-background p-3 text-sm"
              onChange={(event) => setMemoryText(event.target.value)} />
          </div>
        )}
        {action.kind === "memory_delete" && <p dir="auto" className="text-sm">{action.text}</p>}
        {action.kind === "memory_clear" && <p className="text-sm">{t.memoryConfirmClear} ({action.count})</p>}

        {action.kind === "delete_entry" && (
          <div className="space-y-2 rounded-md border border-dashed border-rule bg-paper-2/60 p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold text-ink">
                {action.note || action.merchantNorm || catLabel(action.categoryKey) || t.entryN}
              </span>
              <span className="num font-bold text-margin">{formatMoney(action.amount, lang)}</span>
            </div>
            <p className="num text-xs text-ink-2">
              {shortDate(action.date, lang)} · #{localDigits(action.entryId, lang)}
            </p>
            <p className="text-xs text-ink-2">{t.actionDeleteConfirmNote}</p>
          </div>
        )}

        {action.kind === "delete_goal" && (
          <div className="space-y-2 rounded-md border border-dashed border-rule bg-paper-2/60 p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span dir="auto" className="font-semibold text-ink">
                {action.name}
              </span>
              <span className="num font-bold text-margin">{formatMoney(action.target, lang)}</span>
            </div>
            <p className="num text-xs text-ink-2">
              {t.goalSaved}: {formatMoney(action.saved, lang)}
            </p>
            <p className="text-xs text-ink-2">{t.actionPermanentDeleteNote}</p>
          </div>
        )}

        {action.kind === "delete_fixed_item" && (
          <div className="space-y-2 rounded-md border border-dashed border-rule bg-paper-2/60 p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span dir="auto" className="font-semibold text-ink">
                {action.name}
              </span>
              <span className="num font-bold text-margin">{formatMoney(action.expected, lang)}</span>
            </div>
            {action.categoryKey && <p className="text-xs text-ink-2">{catLabel(action.categoryKey)}</p>}
            <p className="text-xs text-ink-2">{t.actionPermanentDeleteNote}</p>
          </div>
        )}

        {action.kind === "delete_target" && (
          <div className="space-y-2 rounded-md border border-dashed border-rule bg-paper-2/60 p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold text-ink">
                {targetKindLabel(action.targetKind, t)}
                {action.categoryKey ? ` · ${catLabel(action.categoryKey)}` : ""}
              </span>
              {action.amount !== null && <span className="num font-bold text-margin">{formatMoney(action.amount, lang)}</span>}
            </div>
            <p className="text-xs text-ink-2">{t.actionPermanentDeleteNote}</p>
          </div>
        )}

        {action.kind === "finding_action" && (
          <div className="space-y-3 rounded-md border border-dashed border-rule bg-paper-2/60 p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs text-ink-2">{t.actionFindingActionLabel}</span>
              <span className="font-semibold text-ink">{findingActionLabel(action.action, t)}</span>
            </div>
            {action.subject && (
              <p className="font-medium text-ink">
                {catLabel(action.categoryKey ?? action.subject) ?? action.subject}
              </p>
            )}
            {action.action === "accept" && action.targetKind && action.targetKind !== "bill_review" && (
              <div className="space-y-1.5">
                <Label htmlFor={fid("famt")}>{t.acceptAmount}</Label>
                <Input
                  id={fid("famt")}
                  className="num h-11 bg-paper"
                  inputMode="decimal"
                  placeholder={t.placeholderTargetAmount}
                  value={findingAmount}
                  disabled={busy}
                  onChange={(e) => setFindingAmount(e.target.value)}
                />
              </div>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            className="h-11 sm:w-32"
            disabled={busy}
            onClick={() => {
              registerConfirm?.(null);
              setStatus("cancelled");
              onStatusChange?.("cancelled");
            }}
          >
            {t.cancel}
          </Button>
          <Button
            type="button"
            variant={destructive ? "destructive" : "default"}
            className="h-11 text-base sm:flex-1"
            onClick={() => void confirm()}
            disabled={busy}
            aria-busy={busy}
          >
            {destructive ? <Trash2Icon className="size-4" aria-hidden /> : <CheckIcon className="size-4" aria-hidden />}
            {busy ? t.actionApplying : t.actionConfirmApply}
          </Button>
        </div>
      </section>
    </div>
  );
}
