"use client";

import { useEffect, useRef, useState } from "react";
import { Ban, Check, CircleCheck, Link2, PencilLine, ReceiptText, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { LinkExpenseSheet } from "@/components/daftar/LinkExpenseSheet";
import { DebtCard } from "@/components/daftar/DebtCard";
import { DebtForm } from "@/components/daftar/DebtForm";
import { DebtLinkSheet } from "@/components/daftar/DebtLinkSheet";
import { DebtPaymentSheet } from "@/components/daftar/DebtPaymentSheet";
import { DebtDepositSheet } from "@/components/daftar/DebtDepositSheet";
import { DebtReceiptSheet } from "@/components/daftar/DebtReceiptSheet";
import { DebtScheduleForm } from "@/components/daftar/DebtScheduleForm";
import { DebtWaiveSheet } from "@/components/daftar/DebtWaiveSheet";
import { PlanActionsSheet, type PlanAction } from "@/components/daftar/PlanActionsSheet";
import { StatementSection } from "./StatementSection";
import { availablePlans, nextPlanDue, nextStatement } from "@/services/statements";
import { GameyaSection } from "@/components/daftar/GameyaSection";
import { PlanForm } from "@/components/daftar/PlanForm";
import { CategoryPicker } from "@/components/CategoryPicker";
import { Money } from "@/components/Money";
import { SpendingChannelPicker } from "@/components/SpendingChannelPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { catName, type CategoryOption } from "@/lib/category-options";
import { piastersToEgpText } from "@/lib/drafts";
import { fill } from "@/lib/insights";
import { namedDate, paymentAmount, progressWindow, rowStatusKey } from "@/lib/installments";
import type { Dict, DictKey, Lang } from "@/lib/i18n";
import { useDict, useLang } from "@/lib/use-dict";
import { cn } from "@/lib/utils";
import { formatMoney } from "@masroof/domain/money";
import type { InstallmentPlanDto, PaymentPreviewDto } from "@/services/installments";
import type { DebtReceiptDto } from "@/services/debts";
import {
  useCategoriesQuery,
  useConvertDebtReceiptMutation,
  useDeleteDebtReceiptMutation,
  useDebtsQuery,
  useStatementsQuery,
  useInstallmentsQuery,
  usePayInstallmentMutation,
  usePreviewInstallmentPaymentMutation,
  useRestoreDebtReceiptMutation,
  useSpendingChannelsQuery,
  useUndoInstallmentPaymentMutation,
  useUndoInstallmentSettlementMutation,
  useUnlinkDebtRepaymentMutation,
  useUnlinkInstallmentPaymentMutation,
  useUnlinkInstallmentSettlementMutation,
} from "@/store/api";

const NO_CATEGORIES: CategoryOption[] = [];

/** One row of up to ten hand-drawn boxes, expandable to the whole plan above ten payments. */
function ProgressMarks({ plan, t, lang, onSelect }: { plan: InstallmentPlanDto; t: Dict; lang: Lang; onSelect: (rowId: number) => void }) {
  const [expanded, setExpanded] = useState(false);
  const live = plan.rows.filter((row) => !row.voided);
  const firstOpen = live.findIndex((row) => row.status !== "settled");
  const nextIndex = firstOpen === -1 ? live.length : firstOpen;
  const { start, count, long } = progressWindow(live.length, nextIndex, { expanded });
  const box = "inline-grid size-7 place-items-center rounded-[3px_6px_4px_5px/6px_3px_6px_4px] border-[1.5px] border-ink-2 bg-paper text-[0.6rem] leading-none";
  return (
    <div className="mt-3">
      <div className={cn("flex items-center gap-1", expanded ? "flex-wrap" : "overflow-x-auto")}>
        {Array.from({ length: count }, (_, offset) => {
          const index = start + offset;
          const row = live[index]!;
          const settled = row.status === "settled";
          const content = settled ? <Check className="size-4" strokeWidth={3} aria-hidden /> : long ? <small aria-hidden>{index + 1}</small> : null;
          const style = cn(box, "min-w-6", settled ? "text-green" : "text-ink-2", index === nextIndex && "border-blue text-blue");
          return settled || (row.matchedAmount ?? 0) >= row.plannedAmount - row.paidAmount ? (
            <span key={row.id} className={style} aria-hidden>
              {content}
            </span>
          ) : (
            <button
              key={row.id}
              type="button"
              onClick={() => onSelect(row.id)}
              aria-label={`${plan.gameya ? t.gameyaDue : t.daftarPayRow} · ${namedDate(row.dueDate, lang)}`}
              className={cn(style, "cursor-pointer hover:bg-paper-2")}
            >
              {content}
            </button>
          );
        })}
      </div>
      {long && (
        <button
          type="button"
          aria-expanded={expanded}
          className="mt-1 min-h-9 text-sm text-blue underline decoration-wavy underline-offset-4"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? t.daftarShowFewer : fill(t.daftarShowAll, { n: String(live.length) })}
        </button>
      )}
    </div>
  );
}

/** One plan on the page: its name, what is left, the progress marks and the next payment. */
export function PlanCard({
  plan,
  category,
  t,
  lang,
  onPay,
  onLink,
  onUnlink,
  onEdit,
  onAction,
  onUnlinkPayoff,
  onUndoPayoff,
}: {
  plan: InstallmentPlanDto;
  category: CategoryOption | undefined;
  t: Dict;
  lang: Lang;
  onPay: (rowId: number) => void;
  onLink: (rowId: number) => void;
  onUnlink: (paymentId: number) => void;
  onEdit: (planId: number) => void;
  onAction: (planId: number, action: PlanAction) => void;
  onUnlinkPayoff: (planId: number, settlementId: number) => void;
  onUndoPayoff: (planId: number, settlementId: number) => void;
}) {
  // An older API leaves the linked payments out: the plan then simply has none.
  const linkedPayments = plan.payments ?? [];
  const payoffs = plan.settlements ?? [];
  // A cancelled plan waits in the history: it takes no new payment and no new link.
  const cancelled = plan.cancelled === true;
  const canDelete = linkedPayments.length === 0 && payoffs.length === 0;
  return (
    <article className="border-b border-rule py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="flex items-center gap-2 font-hand text-2xl">
          <ReceiptText className="size-5 text-green" aria-hidden />
          {plan.name}
        </h2>
        <p className="text-sm text-ink-2">
          {t.daftarRemaining} <strong className="text-base text-ink"><Money value={plan.remainingAmount} lang={lang} /></strong>
        </p>
      </div>
      {category && <span className="mt-0.5 inline-block text-xs text-ink-2">{catName(category, lang)}</span>}

      {cancelled && (
        <section className="mt-2 rounded-sm border border-rule p-3 text-sm" aria-label={t.daftarCancelled}>
          <p className="font-medium">
            <span className="stamp px-1.5 py-0.5 text-xs">{t.daftarCancelled}</span>{" "}
            {plan.cancelledAt && (
              <span className="text-ink-2">
                {t.daftarCancelledOn} <bdi>{namedDate(plan.cancelledAt, lang)}</bdi>
              </span>
            )}
          </p>
          {typeof plan.cancelledUnpaidAmount === "number" && (
            <p className="mt-1 text-ink-2">
              {t.daftarCancelledUnpaid} <Money value={plan.cancelledUnpaidAmount} lang={lang} />
            </p>
          )}
          {plan.cancellationReason && <p className="mt-1 text-ink-2 wrap-anywhere">{plan.cancellationReason}</p>}
        </section>
      )}

      {plan.priorCount !== null && (
        <p className="mt-1 text-sm text-ink-2">
          {fill(t.daftarPriorPaid, { n: String(plan.priorCount) })}
          {plan.priorAmount !== null && (
            <>
              {" · "}
              <Money value={plan.priorAmount} lang={lang} />
            </>
          )}
        </p>
      )}
      {(plan.priorAmount !== null || plan.paidAmount > 0) && (
        <p className="text-sm text-ink-2">
          {t.daftarPaidSoFar} <Money value={(plan.priorAmount ?? 0) + plan.paidAmount} lang={lang} />
        </p>
      )}

      {plan.rows.map((row) => {
        if (!row.matchedAmount) return null;
        const remaining = rowUnpaid(plan, row.id);
        return (
          <p key={row.id} className="mt-2 text-sm">
            <a href="#statements" className="text-blue underline">{t.statementOnly} · <Money value={row.matchedAmount} lang={lang} /></a>
            {remaining > 0 && <> · {t.statementUnmatched} <Money value={remaining} lang={lang} /></>}
            {" "}· <bdi>{namedDate(row.dueDate, lang)}</bdi>
          </p>
        );
      })}

      <ProgressMarks plan={plan} t={t} lang={lang} onSelect={onPay} />

      {linkedPayments.length > 0 && (
        <section className="mt-3">
          <h3 className="text-sm text-ink-2">{t.daftarLinkPayments}</h3>
          <ul className="mt-1 space-y-1">
            {linkedPayments.map((payment) => (
              <li
                key={payment.id}
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-rule/70 pb-1 text-sm"
              >
                <span className="num">
                  <Money value={payment.amount} lang={lang} /> · <bdi>{namedDate(payment.date, lang)}</bdi>
                </span>
                <span className="text-ink-2">
                  {lang === "ar" ? payment.categoryNameAr : payment.categoryNameEn} ·{" "}
                  {payment.channelName ?? t.unassigned}
                </span>
                <Button variant="ghost" className="h-11" onClick={() => onUnlink(payment.id)}>
                  {t.daftarUnlink}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {payoffs.length > 0 && (
        <section className="mt-3">
          <h3 className="text-sm text-ink-2">{t.daftarPayoff}</h3>
          <ul className="mt-1 space-y-1">
            {payoffs.map((payoff) => (
              <li
                key={payoff.id}
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-rule/70 pb-1 text-sm"
              >
                <span className="num">
                  <Money value={payoff.amount} lang={lang} /> · <bdi>{namedDate(payoff.date, lang)}</bdi>
                </span>
                <span className="text-ink-2">
                  {lang === "ar" ? payoff.categoryNameAr : payoff.categoryNameEn} ·{" "}
                  {payoff.channelName ?? t.unassigned}
                </span>
                <span className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    className="h-11"
                    aria-label={`${t.daftarUndoPayoff}: ${plan.name}`}
                    onClick={() => onUndoPayoff(plan.id, payoff.id)}
                  >
                    {t.undo}
                  </Button>
                  <Button variant="ghost" className="h-11" onClick={() => onUnlinkPayoff(plan.id, payoff.id)}>
                    {t.daftarUnlink}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!cancelled && (
        <p className="mt-2 text-sm text-ink-2">
          {fill(t.daftarLeftOfTotal, { left: String(plan.remainingCount), total: String(plan.totalCount) })}
          {plan.lastDueDate && (
            <>
              {" · "}
              {t.daftarLast} <bdi>{namedDate(plan.lastDueDate, lang)}</bdi>
            </>
          )}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        {plan.nextDue ? (
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-lg font-semibold"><Money value={plan.nextDue.amount} lang={lang} /></span>
            <span className="text-sm text-ink-2">{namedDate(plan.nextDue.dueDate, lang)}</span>
            {plan.overdue && <span className="stamp px-1.5 py-0.5 text-xs">{t.daftarOverdue}</span>}
          </p>
        ) : (
          <span className="stamp">{cancelled ? t.daftarCancelled : plan.remainingAmount ? t.statementOnly : t.daftarSettled}</span>
        )}
        {plan.nextDue && !cancelled && (
          <Button variant="outline" className="h-11" onClick={() => onPay(plan.nextDue!.rowId)}>
            <PencilLine aria-hidden />
            {t.daftarRecord}
          </Button>
        )}
        {plan.nextDue && !cancelled && (
          <Button variant="outline" className="h-11" onClick={() => onLink(plan.nextDue!.rowId)}>
            <Link2 aria-hidden />
            {t.daftarLink}
          </Button>
        )}
        {!plan.hasStatement && !plan.completed && !cancelled && (
          <Button variant="ghost" className="h-11" onClick={() => onEdit(plan.id)}>
            <PencilLine aria-hidden />
            {t.daftarEdit}
          </Button>
        )}
        {plan.hasStatement ? null : cancelled ? (
          <Button variant="outline" className="h-11" onClick={() => onAction(plan.id, "restore")}>
            <RotateCcw aria-hidden />
            {t.daftarRestore}
          </Button>
        ) : (
          <>
            {plan.remainingAmount > 0 && (
              <Button variant="outline" className="h-11" onClick={() => onAction(plan.id, "settle")}>
                <CircleCheck aria-hidden />
                {t.daftarSettle}
              </Button>
            )}
            <Button variant="ghost" className="h-11" onClick={() => onAction(plan.id, "cancel")}>
              <Ban aria-hidden />
              {t.daftarCancel}
            </Button>
            {canDelete && (
              <Button variant="ghost" className="h-11" onClick={() => onAction(plan.id, "delete")}>
                <Trash2 aria-hidden />
                {t.daftarDelete}
              </Button>
            )}
          </>
        )}
      </div>
    </article>
  );
}

function PreviewLine({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-rule/70 pb-1 last:border-0">
      <dt className="text-ink-2">{label}</dt>
      <dd className="text-end font-medium">{children}</dd>
    </div>
  );
}

function PaymentPreview({ preview, t, lang, contribution }: { contribution: boolean; preview: PaymentPreviewDto | null; t: Dict; lang: Lang }) {
  const beforeAfter = (before: number, after: number) => (
    <>
      <Money value={after} lang={lang} />{" "}
      <span className="text-xs text-ink-2">
        ({t.daftarBefore} <Money value={before} lang={lang} />)
      </span>
    </>
  );
  return (
    <dl className="space-y-1.5 rounded-sm border border-rule p-3 text-sm">
      <PreviewLine label={t.payCycle}>
        {preview ? <><bdi>{namedDate(preview.cycle.start, lang)}</bdi> – <bdi>{namedDate(preview.cycle.end, lang)}</bdi></> : "…"}
      </PreviewLine>
      <PreviewLine label={t.daftarPayRowAfter}>{preview ? t[rowStatusKey(preview.rowStatusAfter)] : "…"}</PreviewLine>
      <PreviewLine label={contribution ? t.gameyaRowLeft : t.daftarPayRowLeft}>{preview ? beforeAfter(preview.unpaidBefore, preview.unpaidAfter) : "…"}</PreviewLine>
      <PreviewLine label={t.daftarPayRemainingAfter}>{preview ? <Money value={preview.remainingAmountAfter} lang={lang} /> : "…"}</PreviewLine>
      <PreviewLine label={t.daftarPayReserve}>{preview ? beforeAfter(preview.reserveBefore, preview.reserveAfter) : "…"}</PreviewLine>
      <PreviewLine label={t.daftarPaySafe}>
        {preview ? beforeAfter(preview.safeToSpendBefore.available, preview.safeToSpendAfter.available) : "…"}
      </PreviewLine>
    </dl>
  );
}

/** What the row still owes: its planned amount minus what its linked payments paid. */
function rowUnpaid(plan: InstallmentPlanDto, rowId: number): number {
  const row = plan.rows.find((item) => item.id === rowId);
  return row ? Math.max(0, row.plannedAmount - row.paidAmount - (row.matchedAmount ?? 0)) : 0;
}

/**
 * Bottom-sheet payment entry: the amount, the actual date, the category and the channel of one
 * installment payment.
 *
 * Any unpaid row of the plan can be paid, early ones included, and the amount can be a part of
 * what the row still owes: the rest stays reserved and the row stays open. The preview shows the
 * affected cycle, the row's resulting status, what is left after the payment, the reserve and
 * Safe-to-Spend before the user confirms.
 */
function PaymentSheet({
  plan,
  rowId: firstRowId,
  date: today,
  t,
  lang,
  categories,
  onLink,
  onClose,
}: {
  plan: InstallmentPlanDto;
  rowId: number;
  date: string;
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  /** The row's other way to settle: link an expense the user already recorded. */
  onLink: (rowId: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [rowId, setRowId] = useState(firstRowId);
  const [date, setDate] = useState(today);
  const [amountText, setAmountText] = useState(() => piastersToEgpText(rowUnpaid(plan, firstRowId)));
  const [categoryKey, setCategoryKey] = useState(() => categories.find((category) => category.id === plan.categoryId)?.key ?? "");
  const [channelId, setChannelId] = useState<number | null>(null);
  const [error, setError] = useState<DictKey | null>(null);
  const [batchId] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `payment-${Date.now()}`));
  const [triggerPreview, result] = usePreviewInstallmentPaymentMutation();
  const [pay, { isLoading }] = usePayInstallmentMutation();
  const [undo] = useUndoInstallmentPaymentMutation();
  const { data: channelData, isError: channelError } = useSpendingChannelsQuery({});
  const channels = channelData?.spendingChannels ?? [];
  const effectiveCategoryKey = categoryKey || categories.find((category) => category.id === plan.categoryId)?.key || "";
  const categoryId = categories.find((category) => category.key === effectiveCategoryKey)?.id;
  const unpaidRows = plan.rows.filter((item) => !item.voided && item.plannedAmount > item.paidAmount + (item.matchedAmount ?? 0));
  const unpaid = rowUnpaid(plan, rowId);
  const typed = paymentAmount(amountText, unpaid);
  const amount = typed.piasters;
  // The API reads amounts in EGP, the row's amounts in piasters.
  const amountEgp = amount === null ? undefined : piastersToEgpText(amount);
  const args = result.originalArgs;
  const preview = args?.planId === plan.id && args.rowId === rowId && args.date === date && args.categoryId === categoryId && args.amount === amountEgp
    ? result.data ?? null : null;
  const selectedChannel = channelId ?? preview?.defaultChannelId ?? null;
  const amountError = typed.over ? "daftarPayOver" : amount === null ? "daftarErrAmount" : null;
  const canConfirm = preview && !isLoading && channelData && categoryId !== undefined && amountError === null &&
    (selectedChannel === null || channels.some((channel) => channel.id === selectedChannel && !channel.archived));
  const row = plan.rows.find((item) => item.id === rowId);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  useEffect(() => {
    if (!date || date > today || categoryId === undefined || amountEgp === undefined || typed.over) return;
    const request = triggerPreview({ planId: plan.id, rowId, amount: amountEgp, date, categoryId });
    return () => request.abort();
  }, [plan.id, rowId, amountEgp, date, today, categoryId, typed.over, triggerPreview]);

  /** Another row of the same plan: its own remainder is the new default amount. */
  function chooseRow(nextRowId: number) {
    setRowId(nextRowId);
    setAmountText(piastersToEgpText(rowUnpaid(plan, nextRowId)));
    setError(null);
  }

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (!preview || !canConfirm) return;
    setError(null);
    try {
      const result = await pay({
        planId: plan.id,
        rowId: preview.rowId,
        amount: piastersToEgpText(preview.amount),
        date,
        ...(categoryId === undefined ? {} : { categoryId }),
        spendingChannelId: selectedChannel,
        batchId,
      }).unwrap();
      toast.success(t.daftarPaySaved, {
        action: {
          label: t.undo,
          onClick: () => {
            void undo(result.payment.paymentId)
              .unwrap()
              .then(() => toast.success(t.daftarPayUndone))
              .catch(() => toast.error(t.daftarPayFailed));
          },
        },
      });
      onClose();
    } catch (cause) {
      const code = (cause as { data?: { code?: string } })?.data?.code;
      setError(code === "insufficient_channel_funds" ? "daftarPayChannelRejected" : "daftarPayFailed");
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="payment-sheet-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
      }}
      className="paper-stock m-0 mt-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-md p-0 shadow-(--shadow-2) backdrop:bg-ink/30"
    >
      <form onSubmit={confirm} className="space-y-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="payment-sheet-title" className="font-hand text-2xl">
              {plan.gameya ? t.gameyaPay : t.daftarPaymentTitle}
            </h2>
            <p className="text-sm text-ink-2 wrap-anywhere">{plan.name}</p>
            {row && <p>{plan.gameya ? t.gameyaDue : t.daftarPayRow} {row.sequence} · <bdi>{namedDate(row.dueDate, lang)}</bdi></p>}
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
          {unpaidRows.length > 1 && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="payment-row">{plan.gameya ? t.gameyaChooseRow : t.daftarPayChooseRow}</Label>
              <NativeSelect id="payment-row" value={rowId} onChange={(event) => chooseRow(Number(event.target.value))}>
                {unpaidRows.map((item) => (
                  <option key={item.id} value={item.id}>
                    {plan.gameya ? t.gameyaDue : t.daftarPayRow} {item.sequence} · {namedDate(item.dueDate, lang)} · {formatMoney(rowUnpaid(plan, item.id), lang)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="payment-amount">{t.daftarPayAmount}</Label>
            <Input
              id="payment-amount"
              className="num h-11"
              inputMode="decimal"
              value={amountText}
              placeholder={t.placeholderAmount}
              aria-invalid={amountError ? true : undefined}
              onChange={(event) => { setAmountText(event.target.value); setError(null); }}
            />
            <p className="text-xs text-ink-2">{fill(t.daftarPayAmountHint, { left: formatMoney(unpaid, lang) })}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payment-date">{t.daftarPayDate}</Label>
            <Input id="payment-date" type="date" required max={today} className="num h-11" value={date} onChange={(event) => { setDate(event.target.value); setError(null); }} />
          </div>
          {categories.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="payment-category">{t.daftarPayCategory}</Label>
              <CategoryPicker
                id="payment-category"
                t={t}
                lang={lang}
                categories={categories}
                value={effectiveCategoryKey}
                onChange={(key) => { setCategoryKey(key); setError(null); }}
                kind="expense"
                nature="variable"
              />
            </div>
          )}
          <div className="space-y-1.5">
            <SpendingChannelPicker
              id="payment-channel"
              label={t.daftarPayChannel}
              unassignedLabel={preview?.defaultChannelId == null ? t.unassigned : undefined}
              value={selectedChannel}
              disabled={!preview || !channelData}
              channels={channels}
              onChange={(id) => { setChannelId(id); setError(null); }}
            />
          </div>
        </div>

        <PaymentPreview contribution={Boolean(plan.gameya)} preview={preview} t={t} lang={lang} />

        {(amountError || error || result.isError || channelError || date > today) && (
          <p role="alert" className="text-sm font-medium text-margin">
            {date > today
              ? t.daftarFuturePayment
              : amountError
                ? t[amountError]
                : error
                  ? t[error]
                  : t.daftarPreviewFailed}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={() => {
              dialog.current?.close();
              onLink(rowId);
            }}
          >
            <Link2 aria-hidden />
            {t.daftarLink}
          </Button>
          <Button type="button" variant="ghost" className="h-11" onClick={() => dialog.current?.close()}>
            {t.cancel}
          </Button>
          <Button type="submit" className="h-11" disabled={!canConfirm} aria-busy={isLoading}>
            <PencilLine aria-hidden />
            {isLoading ? t.daftarPaySaving : plan.gameya ? t.gameyaPay : t.daftarPayConfirm}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

/** The standalone Daftar: dues before payday, plan cards with checked progress, and payment entry. */
export function DaftarView({ today }: { today: string }) {
  const t = useDict();
  const lang = useLang();
  const daftarQuery = useInstallmentsQuery({ today });
  const debtsQuery = useDebtsQuery({ today });
  const categoryQuery = useCategoriesQuery();
  const daftar = daftarQuery.currentData;
  const debts = debtsQuery.currentData;
  const categoryData = categoryQuery.data;
  const [paying, setPaying] = useState<{ planId: number; rowId: number } | null>(null);
  const [linking, setLinking] = useState<{ planId: number; rowId: number } | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [action, setAction] = useState<{ planId: number; action: PlanAction } | null>(null);
  const [showDebtForm, setShowDebtForm] = useState(false);
  const [payingDebt, setPayingDebt] = useState<number | null>(null);
  const [linkingDebt, setLinkingDebt] = useState<number | null>(null);
  const [schedulingDebt, setSchedulingDebt] = useState<number | null>(null);
  const [waivingDebt, setWaivingDebt] = useState<number | null>(null);
  /** The receipt sheet: a new receipt for a debt, or the one being corrected. */
  const [receiptSheet, setReceiptSheet] = useState<{ debtId: number; receipt?: DebtReceiptDto } | null>(null);
  /** The debts whose receipt prompt the user skipped in this session. */
  const [skippedReceipts, setSkippedReceipts] = useState<Set<number>>(new Set());
  const [unlink] = useUnlinkInstallmentPaymentMutation();
  const [unlinkPayoff] = useUnlinkInstallmentSettlementMutation();
  const [undoPayoff] = useUndoInstallmentSettlementMutation();
  const [unlinkDebt] = useUnlinkDebtRepaymentMutation();
  const [depositDebtId, setDepositDebtId] = useState<number | null>(null);
  const [convertReceipt] = useConvertDebtReceiptMutation();
  const [deleteReceipt] = useDeleteDebtReceiptMutation();
  const [restoreReceipt] = useRestoreDebtReceiptMutation();
  const categories = categoryData?.categories ?? NO_CATEGORIES;
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const statementsQuery = useStatementsQuery();
  const statements = statementsQuery.data?.statements ?? [];
  const plans = availablePlans(daftar?.plans ?? [], statements);
  // A cancelled plan waits in the history: it is inactive and takes no new payment.
  const gameyas = plans.filter((plan) => plan.gameya);
  const installments = plans.filter((plan) => !plan.gameya);
  const activePlans = installments.filter((plan) => plan.cancelled !== true);
  const cancelledPlans = installments.filter((plan) => plan.cancelled === true);
  const payingPlan = paying ? plans.find((plan) => plan.id === paying.planId) : undefined;
  const linkingPlan = linking ? plans.find((plan) => plan.id === linking.planId) : undefined;
  const editingPlan = editing === null ? undefined : plans.find((plan) => plan.id === editing);
  const actionPlan = action ? plans.find((plan) => plan.id === action.planId) : undefined;
  const debtList = debts?.debts ?? [];
  const payingDebtRow = payingDebt === null ? undefined : debtList.find((debt) => debt.id === payingDebt);
  const linkingDebtRow = linkingDebt === null ? undefined : debtList.find((debt) => debt.id === linkingDebt);
  const schedulingDebtRow = schedulingDebt === null ? undefined : debtList.find((debt) => debt.id === schedulingDebt);
  const waivingDebtRow = waivingDebt === null ? undefined : debtList.find((debt) => debt.id === waivingDebt);
  const depositDebt = debtList.find((debt) => debt.id === depositDebtId);
  const receiptDebtRow = receiptSheet === null ? undefined : debtList.find((debt) => debt.id === receiptSheet.debtId);
  /** The debts with agreed dates, and the ones that stay flexible. */
  const scheduledDebts = debtList.filter((debt) => debt.schedule && !debt.schedule.flexible);
  const flexibleDebts = debtList.filter((debt) => !debt.schedule || debt.schedule.flexible);
  /** The next due of the whole Daftar: the plan's or the debt's, whichever comes first. */
  const planNext = nextPlanDue(plans);
  const debtNext = debts?.nextDue ?? null;
  const nextPlan = planNext && (!debtNext || planNext.dueDate <= debtNext.dueDate) ? planNext : null;
  const nextDebt = nextPlan ? null : debtNext;
  const nextBill = nextStatement(statements);
  const dueDate = nextPlan?.dueDate ?? nextDebt?.dueDate;
  const billFirst = nextBill && (!dueDate || nextBill.dueDate <= dueDate);

  /** Removes a link and keeps the expense: it goes back to being ordinary spending. */
  async function unlinkPayment(paymentId: number) {
    try {
      await unlink(paymentId).unwrap();
      toast.success(t.daftarUnlinked);
    } catch {
      toast.error(t.daftarUnlinkFailed);
    }
  }

  /** Removes a payoff's whole allocation set and keeps the expense. */
  async function unlinkPayoffAction(planId: number, settlementId: number) {
    try {
      await unlinkPayoff(settlementId).unwrap();
      toast.success(t.daftarUnlinked);
    } catch {
      toast.error(t.daftarUnlinkFailed);
    }
  }

  /** Undoes a payoff: the expense it made and every allocation it made go together. */
  async function undoPayoffAction(planId: number, settlementId: number) {
    try {
      await undoPayoff(settlementId).unwrap();
      toast.success(t.daftarPayoffUndone);
    } catch {
      toast.error(t.daftarPayoffFailed);
    }
  }

  /** Removes a repayment's link and keeps the expense: it goes back to being ordinary spending. */
  async function unlinkDebtRepayment(repaymentId: number) {
    try {
      await unlinkDebt(repaymentId).unwrap();
      toast.success(t.debtUnlinked);
    } catch {
      toast.error(t.debtUnlinkFailed);
    }
  }

  async function convertToIncome(id: number) {
    try {
      await convertReceipt(id).unwrap();
      toast.success(t.debtConverted);
    } catch {
      toast.error(t.debtConvertFailed);
    }
  }

  /** Soft-deletes a receipt: the channel loses the inflow, or the API refuses the change. */
  async function removeDebtReceipt(receiptId: number) {
    try {
      await deleteReceipt(receiptId).unwrap();
      toast.success(t.debtReceiptDeleted);
    } catch {
      toast.error(t.debtReceiptDeleteFailed);
    }
  }

  /** Brings a deleted receipt back: the channel is credited once again. */
  async function bringBackDebtReceipt(receiptId: number) {
    try {
      await restoreReceipt(receiptId).unwrap();
      toast.success(t.debtReceiptRestored);
    } catch {
      toast.error(t.debtReceiptRestoreFailed);
    }
  }

  if (!daftar || !categoryData || !statementsQuery.data) {
    if (daftarQuery.isError || categoryQuery.isError || statementsQuery.isError) {
      return <div role="alert">{t.daftarLoadFailed} <Button onClick={() => { void daftarQuery.refetch(); void categoryQuery.refetch(); void statementsQuery.refetch(); }}>{t.retry}</Button></div>;
    }
    return <p role="status">{t.daftarLoading}</p>;
  }

  return (
    <div className="ruled pad-margin min-h-[60dvh] pb-16 wrap-anywhere">
      <header className="border-b-[3px] border-double border-ink pb-2">
        <p className="num text-sm text-ink-2">
          {t.daftarSection} · {namedDate(today, lang)}
        </p>
        <h1 className="page-title">{t.daftarTitle}</h1>
        <p className="mt-1 max-w-prose font-hand text-lg text-blue">{t.daftarIntro}</p>
      </header>

      <section className="mt-5 flex flex-wrap items-start justify-between gap-4" aria-live="polite">
        <div>
          <p className="kicker">{t.daftarDueBeforePayday}</p>
          <strong className="font-display text-3xl">
            <Money value={(daftar?.reservedThisCycle ?? 0) + (debts?.reservedThisCycle ?? 0)} lang={lang} />
          </strong>
        </div>
        {billFirst ? (
          <a href="#statements" className="paper-stock-2 block w-full max-w-xs px-4 py-3 text-start shadow-[var(--shadow-1)]">
            <span className="kicker block">{t.statementNext}</span>
            <Money value={nextBill.amount} lang={lang} /> · <bdi>{namedDate(nextBill.dueDate, lang)}</bdi>
          </a>
        ) : nextPlan || nextDebt ? (
          <button
            type="button"
            onClick={() => {
              if (nextPlan) setPaying({ planId: nextPlan.planId, rowId: nextPlan.rowId });
              else if (nextDebt) setPayingDebt(nextDebt.debtId);
            }}
            className="paper-stock-2 relative w-full max-w-xs rotate-1 px-4 py-3 text-start shadow-[var(--shadow-1)]"
          >
            <span aria-hidden className="tape -top-2 start-6 -rotate-3" />
            <span className="kicker block text-sm">{nextPlan && gameyas.some((plan) => plan.id === nextPlan.planId) ? t.gameyaDue : t.daftarNextUp}</span>
            <b className="font-hand text-xl">{nextPlan ? nextPlan.planName : nextDebt!.debtName}</b>
            <span className="mt-1 flex flex-wrap gap-x-2 text-sm">
              <Money value={nextPlan ? nextPlan.amount : nextDebt!.amount} lang={lang} />
              <bdi>{namedDate(nextPlan ? nextPlan.dueDate : nextDebt!.dueDate, lang)}</bdi>
            </span>
          </button>
        ) : (
          <span className="stamp">{t.daftarNothingDue}</span>
        )}
      </section>

      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule pb-1">
        <span className="relative font-hand text-xl">
          {t.daftarSection}
          <svg aria-hidden viewBox="0 0 100 10" preserveAspectRatio="none" className="absolute -bottom-1 start-0 h-2 w-full text-margin">
            <path d="M2 7Q41 -1 98 4Q63 4 21 9" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </span>
        <button type="button" className="ms-auto min-h-11 font-hand text-lg text-blue" onClick={() => setShowForm((value) => !value)}>
          {t.daftarNew}
        </button>
      </div>

      {showForm && !editingPlan && (
        <PlanForm t={t} lang={lang} today={today} categories={categories} onDone={() => setShowForm(false)} />
      )}

      {editingPlan && (
        <PlanForm
          key={editingPlan.id}
          t={t}
          lang={lang}
          today={today}
          categories={categories}
          plan={editingPlan}
          onDone={() => setEditing(null)}
        />
      )}

      {installments.length === 0 ? (
        <section className="py-10">
          <h2 className="font-hand text-3xl text-green">{t.daftarEmptyTitle}</h2>
          <p className="mt-2 max-w-prose text-ink-2">{t.daftarEmptyBody}</p>
        </section>
      ) : (
        <>
          {activePlans.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              category={categoryById.get(plan.categoryId)}
              t={t}
              lang={lang}
              onPay={(rowId) => setPaying({ planId: plan.id, rowId })}
              onLink={(rowId) => setLinking({ planId: plan.id, rowId })}
              onUnlink={(paymentId) => void unlinkPayment(paymentId)}
              onEdit={(planId) => {
                setShowForm(false);
                setEditing(planId);
              }}
              onAction={(planId, next) => {
                setShowForm(false);
                setEditing(null);
                setAction({ planId, action: next });
              }}
              onUnlinkPayoff={(planId, settlementId) => void unlinkPayoffAction(planId, settlementId)}
            onUndoPayoff={(planId, settlementId) => void undoPayoffAction(planId, settlementId)}
            />
          ))}
          {cancelledPlans.length > 0 && (
            <section aria-labelledby="daftar-cancelled-plans" className="mt-8">
              <h2 id="daftar-cancelled-plans" className="border-b border-rule pb-1 font-hand text-xl text-ink-2">
                {t.daftarCancelledSection}
              </h2>
              {cancelledPlans.map((plan) => (
                <PlanCard
                  key={plan.id}
                  plan={plan}
                  category={categoryById.get(plan.categoryId)}
                  t={t}
                  lang={lang}
                  onPay={(rowId) => setPaying({ planId: plan.id, rowId })}
                  onLink={(rowId) => setLinking({ planId: plan.id, rowId })}
                  onUnlink={(paymentId) => void unlinkPayment(paymentId)}
                  onEdit={(planId) => {
                    setShowForm(false);
                    setEditing(planId);
                  }}
                  onAction={(planId, next) => {
                    setShowForm(false);
                    setEditing(null);
                    setAction({ planId, action: next });
                  }}
                  onUnlinkPayoff={(planId, settlementId) => void unlinkPayoffAction(planId, settlementId)}
            onUndoPayoff={(planId, settlementId) => void undoPayoffAction(planId, settlementId)}
                />
              ))}
            </section>
          )}
        </>
      )}

      {statementsQuery.data && (
        <StatementSection plans={plans} today={today} lang={lang} t={t} data={statementsQuery.data} />
      )}

      <GameyaSection
        plans={gameyas}
        today={today}
        t={t}
        lang={lang}
        onPay={(planId, rowId) => setPaying({ planId, rowId })}
      />

      {paying && payingPlan && (
        <PaymentSheet
          plan={payingPlan}
          rowId={paying.rowId}
          date={today}
          t={t}
          lang={lang}
          categories={categories}
          onLink={(rowId) => {
            setPaying(null);
            setLinking({ planId: payingPlan.id, rowId });
          }}
          onClose={() => setPaying(null)}
        />
      )}

      {linking && linkingPlan && (
        <LinkExpenseSheet
          plan={linkingPlan}
          rowId={linking.rowId}
          t={t}
          lang={lang}
          categories={categories}
          onClose={() => setLinking(null)}
        />
      )}

      {action && actionPlan && (
        <PlanActionsSheet
          plan={actionPlan}
          action={action.action}
          today={today}
          t={t}
          lang={lang}
          categories={categories}
          onClose={() => setAction(null)}
        />
      )}

      <section aria-labelledby="daftar-debts" className="mt-10">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule pb-1">
          <span id="daftar-debts" className="relative font-hand text-xl">
            {t.debtSection}
            <svg aria-hidden viewBox="0 0 100 10" preserveAspectRatio="none" className="absolute -bottom-1 start-0 h-2 w-full text-margin">
              <path d="M2 7Q41 -1 98 4Q63 4 21 9" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
          </span>
          <button
            type="button"
            className="ms-auto min-h-11 font-hand text-lg text-blue"
            onClick={() => setShowDebtForm((value) => !value)}
          >
            {t.debtNew}
          </button>
        </div>
        <p className="mt-2 max-w-prose text-sm text-ink-2">{t.debtSectionIntro}</p>

        {showDebtForm && (
          <DebtForm t={t} onDone={() => setShowDebtForm(false)} />
        )}

        {schedulingDebtRow && (
          <DebtScheduleForm
            key={schedulingDebtRow.id}
            t={t}
            lang={lang}
            today={today}
            debt={schedulingDebtRow}
            onDone={() => setSchedulingDebt(null)}
          />
        )}

        {debtsQuery.isError ? (
          <p role="alert" className="py-6 text-sm text-ink-2">
            {t.debtLoadFailed}{" "}
            <Button onClick={() => void debtsQuery.refetch()}>{t.retry}</Button>
          </p>
        ) : debtList.length === 0 ? (
          <div className="py-10">
            <h3 className="font-hand text-2xl text-green">{t.debtEmptyTitle}</h3>
            <p className="mt-2 max-w-prose text-ink-2">{t.debtEmptyBody}</p>
          </div>
        ) : (
          <>
            {debts && debts.totalOwed > 0 && (
              <p className="mt-2 text-sm text-ink-2">
                {t.debtTotalOwed} <Money value={debts.totalOwed} lang={lang} />
                {debts.paidThisCycle > 0 && (
                  <>
                    {" · "}
                    {t.debtThisCycle} <Money value={debts.paidThisCycle} lang={lang} />
                  </>
                )}
                {debts.reservedThisCycle > 0 && (
                  <>
                    {" · "}
                    {t.debtReservedLabel} <Money value={debts.reservedThisCycle} lang={lang} />
                  </>
                )}
              </p>
            )}
            {scheduledDebts.length > 0 && (
              <section aria-labelledby="daftar-scheduled-debts" className="mt-3">
                <h3 id="daftar-scheduled-debts" className="border-b border-rule pb-1 font-hand text-xl text-ink-2">
                  {t.debtScheduled}
                </h3>
                {scheduledDebts.map((debt) => (
                  <DebtCard
                    key={debt.id}
                    debt={debt}
                    t={t}
                    lang={lang}
                    onPay={(debtId) => setPayingDebt(debtId)}
                    onLink={(debtId) => setLinkingDebt(debtId)}
                    onUnlink={(repaymentId) => void unlinkDebtRepayment(repaymentId)}
                    onSchedule={(debtId) => setSchedulingDebt(debtId)}
                    onWaive={(debtId) => setWaivingDebt(debtId)}
                    onMatchDeposit={setDepositDebtId}
                    onConvertReceipt={convertToIncome}
                    onRecordReceipt={(debtId) => setReceiptSheet({ debtId })}
                    onEditReceipt={(receipt) => setReceiptSheet({ debtId: receipt.debtId, receipt })}
                    onDeleteReceipt={(receiptId) => void removeDebtReceipt(receiptId)}
                    onRestoreReceipt={(receiptId) => void bringBackDebtReceipt(receiptId)}
                    onSkipReceipt={(debtId) => setSkippedReceipts((current) => new Set(current).add(debtId))}
                    receiptSkipped={skippedReceipts.has(debt.id)}
                  />
                ))}
              </section>
            )}
            {flexibleDebts.length > 0 && (
              <section
                aria-labelledby={scheduledDebts.length > 0 ? "daftar-flexible-debts" : undefined}
                className="mt-3"
              >
                {scheduledDebts.length > 0 && (
                  <h3 id="daftar-flexible-debts" className="border-b border-rule pb-1 font-hand text-xl text-ink-2">
                    {t.debtFlexible}
                  </h3>
                )}
                {flexibleDebts.map((debt) => (
                  <DebtCard
                    key={debt.id}
                    debt={debt}
                    t={t}
                    lang={lang}
                    onPay={(debtId) => setPayingDebt(debtId)}
                    onLink={(debtId) => setLinkingDebt(debtId)}
                    onUnlink={(repaymentId) => void unlinkDebtRepayment(repaymentId)}
                    onSchedule={(debtId) => setSchedulingDebt(debtId)}
                    onWaive={(debtId) => setWaivingDebt(debtId)}
                    onMatchDeposit={setDepositDebtId}
                    onConvertReceipt={convertToIncome}
                    onRecordReceipt={(debtId) => setReceiptSheet({ debtId })}
                    onEditReceipt={(receipt) => setReceiptSheet({ debtId: receipt.debtId, receipt })}
                    onDeleteReceipt={(receiptId) => void removeDebtReceipt(receiptId)}
                    onRestoreReceipt={(receiptId) => void bringBackDebtReceipt(receiptId)}
                    onSkipReceipt={(debtId) => setSkippedReceipts((current) => new Set(current).add(debtId))}
                    receiptSkipped={skippedReceipts.has(debt.id)}
                  />
                ))}
              </section>
            )}
          </>
        )}
      </section>

      {payingDebtRow && (
        <DebtPaymentSheet
          debt={payingDebtRow}
          date={today}
          t={t}
          lang={lang}
          categories={categories}
          onLink={(debtId) => {
            setPayingDebt(null);
            setLinkingDebt(debtId);
          }}
          onClose={() => setPayingDebt(null)}
        />
      )}

      {linkingDebtRow && (
        <DebtLinkSheet
          debt={linkingDebtRow}
          t={t}
          lang={lang}
          categories={categories}
          onClose={() => setLinkingDebt(null)}
        />
      )}

      {waivingDebtRow && (
        <DebtWaiveSheet debt={waivingDebtRow} t={t} lang={lang} onClose={() => setWaivingDebt(null)} />
      )}

      {depositDebt && (
        <DebtDepositSheet
          debt={depositDebt}
          lang={lang}
          t={t}
          onConvert={convertToIncome}
          onClose={() => setDepositDebtId(null)}
        />
      )}
      {receiptDebtRow && receiptSheet && (
        <DebtReceiptSheet
          key={`${receiptSheet.debtId}-${receiptSheet.receipt?.id ?? "new"}`}
          debt={receiptDebtRow}
          receipt={receiptSheet.receipt}
          defaultChannelId={debts?.defaultChannelId ?? null}
          date={today}
          t={t}
          lang={lang}
          onClose={() => setReceiptSheet(null)}
        />
      )}
    </div>
  );
}
