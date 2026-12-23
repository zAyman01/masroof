"use client";

import { useEffect, useRef, useState } from "react";
import { Link2, PencilLine, X } from "lucide-react";
import { toast } from "sonner";
import { CategoryPicker } from "@/components/CategoryPicker";
import { Money } from "@/components/Money";
import { SpendingChannelPicker } from "@/components/SpendingChannelPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CategoryOption } from "@/lib/category-options";
import { repaymentProblem, repaymentReady } from "@/lib/debts";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import { namedDate } from "@/lib/installments";
import type { Dict, DictKey, Lang } from "@/lib/i18n";
import {
  usePayDebtMutation,
  usePreviewDebtRepaymentMutation,
  useSpendingChannelsQuery,
  useUndoDebtRepaymentMutation,
} from "@/store/api";
import type { PersonalDebtDto } from "@/services/debts";

/**
 * Bottom-sheet payment entry: the amount, the actual date, the category and the channel of one
 * debt repayment.
 *
 * The amount can be a part of what the debt still owes: the rest stays owed, and the debt is never
 * overpaid. The preview shows the Pay Cycle it counts in, what is left after the payment and
 * Safe-to-Spend before the user confirms.
 */
export function DebtPaymentSheet({
  debt,
  date: today,
  t,
  lang,
  categories,
  onLink,
  onClose,
}: {
  debt: PersonalDebtDto;
  date: string;
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  /** The repayment's other way to settle: link an expense the user already recorded. */
  onLink: (debtId: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState(today);
  const [amountText, setAmountText] = useState(() => piastersToEgpText(debt.remainingAmount));
  const [categoryKey, setCategoryKey] = useState("");
  const [channelId, setChannelId] = useState<number | null>(null);
  const [error, setError] = useState<DictKey | null>(null);
  const [batchId] = useState(() =>
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `repayment-${Date.now()}`,
  );
  const [triggerPreview, previewResult] = usePreviewDebtRepaymentMutation();
  const [pay, { isLoading }] = usePayDebtMutation();
  const [undo] = useUndoDebtRepaymentMutation();
  const { data: channelData, isError: channelError } = useSpendingChannelsQuery({});
  const channels = channelData?.spendingChannels ?? [];

  const effectiveCategoryKey =
    categoryKey || categories.find((category) => category.kind === "expense" && !category.archived)?.key || "";
  const categoryId = categories.find((category) => category.key === effectiveCategoryKey)?.id;
  const problem = repaymentProblem(amountText, debt.remainingAmount);
  const piasters = egpTextToPiasters(amountText);
  // The API reads amounts in EGP, the debt's amounts in piasters.
  const amountEgp = piasters === null ? undefined : piastersToEgpText(piasters);

  const args = previewResult.originalArgs;
  const preview =
    args && args.debtId === debt.id && args.date === date && args.categoryId === categoryId && args.amount === amountEgp
      ? previewResult.data ?? null
      : null;
  const selectedChannel = channelId ?? preview?.defaultChannelId ?? null;
  const canConfirm =
    preview !== null &&
    !isLoading &&
    channelData !== undefined &&
    categoryId !== undefined &&
    repaymentReady({
      amountText,
      remaining: debt.remainingAmount,
      categoryId,
      channelId: selectedChannel,
      channelKnown:
        selectedChannel === null || channels.some((channel) => channel.id === selectedChannel && !channel.archived),
    });

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  useEffect(() => {
    if (!date || date > today || categoryId === undefined || amountEgp === undefined) return;
    const request = triggerPreview({ debtId: debt.id, amount: amountEgp, date, categoryId });
    return () => request.abort();
  }, [debt.id, amountEgp, date, today, categoryId, triggerPreview]);

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (!preview || !canConfirm) return;
    setError(null);
    try {
      const result = await pay({
        debtId: debt.id,
        amount: piastersToEgpText(preview.amount),
        date,
        categoryId,
        spendingChannelId: selectedChannel,
        batchId,
      }).unwrap();
      toast.success(t.debtPaySaved, {
        action: {
          label: t.undo,
          onClick: () => {
            void undo(result.repayment.repaymentId)
              .unwrap()
              .then(() => toast.success(t.daftarPayUndone))
              .catch(() => toast.error(t.debtPayFailed));
          },
        },
      });
      onClose();
    } catch (cause) {
      const code = (cause as { data?: { code?: string } })?.data?.code;
      setError(code === "insufficient_channel_funds" ? "debtPayChannelRejected" : "debtPayFailed");
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="debt-payment-sheet-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
      }}
      className="paper-stock m-0 mt-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-md p-0 shadow-(--shadow-2) backdrop:bg-ink/30"
    >
      <form onSubmit={confirm} className="space-y-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="debt-payment-sheet-title" className="font-hand text-2xl">
              {t.debtPayTitle}
            </h2>
            <p className="text-sm text-ink-2 wrap-anywhere">{debt.name}</p>
            <p className="text-sm">
              {t.debtRemaining} <Money value={debt.remainingAmount} lang={lang} />
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label={t.cancel}
            className="inline-grid size-10 shrink-0 place-items-center rounded-md text-ink-2 hover:bg-paper-2 hover:text-ink"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="debt-payment-amount">{t.debtPayAmount}</Label>
            <Input
              id="debt-payment-amount"
              className="num h-11"
              inputMode="decimal"
              value={amountText}
              placeholder={t.placeholderAmount}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setAmountText(event.target.value);
                setError(null);
              }}
            />
            <p className="text-xs text-ink-2">
              {t.debtPayAmountHint.replace("{left}", piastersToEgpText(debt.remainingAmount))}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="debt-payment-date">{t.debtPayDate}</Label>
            <Input
              id="debt-payment-date"
              type="date"
              required
              max={today}
              className="num h-11"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setError(null);
              }}
            />
          </div>
          {categories.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="debt-payment-category">{t.debtPayCategory}</Label>
              <CategoryPicker
                id="debt-payment-category"
                t={t}
                lang={lang}
                categories={categories}
                value={effectiveCategoryKey}
                onChange={(key) => {
                  setCategoryKey(key);
                  setError(null);
                }}
                kind="expense"
                nature="variable"
              />
            </div>
          )}
          <div className="space-y-1.5">
            <SpendingChannelPicker
              id="debt-payment-channel"
              label={t.debtPayChannel}
              unassignedLabel={preview?.defaultChannelId == null ? t.unassigned : undefined}
              value={selectedChannel}
              disabled={!preview || !channelData}
              channels={channels}
              onChange={(id) => {
                setChannelId(id);
                setError(null);
              }}
            />
          </div>
        </div>

        {preview && (
          <dl className="space-y-1.5 rounded-sm border border-rule p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-rule/70 pb-1">
              <dt className="text-ink-2">{t.payCycle}</dt>
              <dd className="text-end font-medium">
                <bdi>{namedDate(preview.cycle.start, lang)}</bdi> – <bdi>{namedDate(preview.cycle.end, lang)}</bdi>
              </dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-rule/70 pb-1">
              <dt className="text-ink-2">{t.debtPayLeftAfter}</dt>
              <dd className="text-end font-medium">
                <Money value={preview.remainingAfter} lang={lang} />{" "}
                <span className="text-xs text-ink-2">
                  ({t.daftarBefore} <Money value={preview.remainingBefore} lang={lang} />)
                </span>
              </dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt className="text-ink-2">{t.debtPaySafe}</dt>
              <dd className="text-end font-medium">
                <Money value={preview.safeToSpendAfter.available} lang={lang} />{" "}
                <span className="text-xs text-ink-2">
                  ({t.daftarBefore} <Money value={preview.safeToSpendBefore.available} lang={lang} />)
                </span>
              </dd>
            </div>
          </dl>
        )}

        {(problem || error || previewResult.isError || channelError || date > today) && (
          <p role="alert" className="text-sm font-medium text-margin">
            {date > today
              ? t.debtFuturePayment
              : problem
                ? t[problem]
                : error
                  ? t[error]
                  : t.debtPreviewFailed}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={() => {
              dialog.current?.close();
              onLink(debt.id);
            }}
          >
            <Link2 aria-hidden />
            {t.debtLink}
          </Button>
          <Button type="button" variant="ghost" className="h-11" onClick={() => dialog.current?.close()}>
            {t.cancel}
          </Button>
          <Button type="submit" className="h-11" disabled={!canConfirm} aria-busy={isLoading}>
            <PencilLine aria-hidden />
            {isLoading ? t.debtPaySaving : t.debtPayConfirm}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
