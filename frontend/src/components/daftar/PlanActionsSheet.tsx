"use client";

import { useEffect, useRef, useState } from "react";
import { Ban, CircleCheck, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { CategoryPicker } from "@/components/CategoryPicker";
import { Money } from "@/components/Money";
import { SpendingChannelPicker } from "@/components/SpendingChannelPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CategoryOption } from "@/lib/category-options";
import { piastersToEgpText } from "@/lib/drafts";
import { namedDate, planActionReady, settlePreviewIsCurrent, settlePreviewMatches } from "@/lib/installments";
import type { Dict, DictKey, Lang } from "@/lib/i18n";
import type { InstallmentPlanDto } from "@/services/installments";
import {
  useCancelInstallmentPlanMutation,
  useDeleteInstallmentPlanMutation,
  usePreviewInstallmentCancellationMutation,
  usePreviewInstallmentRestoreMutation,
  usePreviewInstallmentSettlementMutation,
  useRestoreInstallmentPlanMutation,
  useSettleInstallmentPlanMutation,
  useSpendingChannelsQuery,
} from "@/store/api";

/** The actions a plan offers besides paying a single installment. */
export type PlanAction = "settle" | "cancel" | "restore" | "delete";

function PreviewLine({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-rule/70 pb-1 last:border-0">
      <dt className="text-ink-2">{label}</dt>
      <dd className="text-end font-medium">{children}</dd>
    </div>
  );
}

/** One row of the plan, as the previews list it. */
function RowList({
  rows,
  t,
  lang,
}: {
  rows: { rowId: number; sequence: number; dueDate: string; paidAmount: number; unpaid: number }[];
  t: Dict;
  lang: Lang;
}) {
  if (rows.length === 0) return null;
  return (
    <ul className="space-y-1 text-sm">
      {rows.map((row) => (
        <li key={row.rowId} className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-rule/70 pb-1">
          <span>
            {t.daftarPayRow} {row.sequence} · <bdi>{namedDate(row.dueDate, lang)}</bdi>
          </span>
          <span className="num">
            <Money value={row.unpaid} lang={lang} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The sheet that pays a plan off, cancels it or brings it back.
 *
 * Every action shows what it would do before it does it: the exact payoff amount and the rows it
 * settles, the unpaid amount and the reserve a cancellation releases, or the reserve that comes
 * back with a restore. Nothing is written until the user confirms.
 */
export function PlanActionsSheet({
  plan,
  action,
  today,
  t,
  lang,
  categories,
  onClose,
}: {
  plan: InstallmentPlanDto;
  action: PlanAction;
  today: string;
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState(today);
  const [categoryKey, setCategoryKey] = useState(
    () => categories.find((category) => category.id === plan.categoryId)?.key ?? "",
  );
  const [channelId, setChannelId] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<DictKey | null>(null);
  const [batchId] = useState(
    () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `payoff-${Date.now()}`),
  );
  const [triggerSettlePreview, settlePreview] = usePreviewInstallmentSettlementMutation();
  const [triggerCancelPreview, cancelPreview] = usePreviewInstallmentCancellationMutation();
  const [triggerRestorePreview, restorePreview] = usePreviewInstallmentRestoreMutation();
  const [settle, { isLoading: settling }] = useSettleInstallmentPlanMutation();
  const [cancel, { isLoading: cancelling }] = useCancelInstallmentPlanMutation();
  const [restore, { isLoading: restoring }] = useRestoreInstallmentPlanMutation();
  const [remove, { isLoading: removing }] = useDeleteInstallmentPlanMutation();
  const { data: channelData } = useSpendingChannelsQuery({});
  const channels = channelData?.spendingChannels ?? [];
  const effectiveCategoryKey = categoryKey || categories.find((category) => category.id === plan.categoryId)?.key || "";
  const categoryId = categories.find((category) => category.key === effectiveCategoryKey)?.id;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  useEffect(() => {
    if (action === "settle") {
      void triggerSettlePreview({ planId: plan.id, date, ...(categoryId === undefined ? {} : { categoryId }) });
      return;
    }
    if (action === "cancel") {
      void triggerCancelPreview({ planId: plan.id });
      return;
    }
    // Deleting a plan has nothing to preview, and a restore does.
    if (action === "restore") void triggerRestorePreview({ planId: plan.id });
  }, [action, plan.id, date, categoryId, triggerSettlePreview, triggerCancelPreview, triggerRestorePreview]);

  const settleData = settlePreview.data;
  const cancelData = cancelPreview.data;
  const restoreData = restorePreview.data;
  const selectedChannel = channelId ?? settleData?.defaultChannelId ?? null;
  const busy = settling || cancelling || restoring || removing;
  // The settle's preview is only good for the terms it was asked about: a date the user changed
  // afterwards leaves it stale, and a stale preview never confirms.
  const settleIsCurrent =
    settleData !== undefined &&
    !settlePreview.isLoading &&
    settlePreviewIsCurrent(settleData, { date }) &&
    settlePreviewMatches(settlePreview.originalArgs, { planId: plan.id, date, categoryId });
  const cancelIsCurrent = cancelData !== undefined && !cancelPreview.isLoading && !cancelPreview.isError;
  const restoreIsCurrent = restoreData !== undefined && !restorePreview.isLoading && !restorePreview.isError;
  const blocked = action === "cancel" ? (cancelData?.blocked ?? null) : null;
  // The Confirm button waits for a preview that loaded, did not fail and still answers the sheet.
  const canConfirm = planActionReady({
    busy,
    previewReady:
      action === "settle"
        ? settleData !== undefined
        : action === "cancel"
          ? cancelData !== undefined
          : action === "restore"
            ? restoreData !== undefined
            : true,
    previewCurrent: action === "settle" ? settleIsCurrent : action === "cancel" ? cancelIsCurrent : action === "restore" ? restoreIsCurrent : true,
    blocked: blocked !== null,
    needsPreview: action !== "delete",
  });

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!canConfirm) {
      setError("daftarPreviewFailed");
      return;
    }
    try {
      if (action === "settle") {
        if (!settleData) return;
        const result = await settle({
          planId: plan.id,
          amount: piastersToEgpText(settleData.amount),
          date,
          ...(categoryId === undefined ? {} : { categoryId }),
          spendingChannelId: selectedChannel,
          batchId,
        }).unwrap();
        toast.success(t.daftarSettleSaved);
        void result;
      } else if (action === "cancel") {
        await cancel({ planId: plan.id, reason: reason.trim() === "" ? null : reason.trim() }).unwrap();
        toast.success(t.daftarCancelSaved);
      } else if (action === "restore") {
        await restore({ planId: plan.id }).unwrap();
        toast.success(t.daftarRestoreSaved);
      } else {
        await remove(plan.id).unwrap();
        toast.success(t.daftarDeleteSaved);
      }
      onClose();
    } catch {
      setError(
        action === "settle"
          ? "daftarSettleFailed"
          : action === "cancel"
            ? "daftarCancelFailed"
            : action === "restore"
              ? "daftarRestoreFailed"
              : "daftarDeleteFailed",
      );
    }
  }

  const title =
    action === "settle"
      ? t.daftarSettleTitle
      : action === "cancel"
        ? t.daftarCancelTitle
        : action === "restore"
          ? t.daftarRestoreTitle
          : t.daftarDeleteTitle;

  return (
    <dialog
      ref={dialog}
      aria-labelledby="plan-action-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
      }}
      className="paper-stock m-0 mt-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-md p-0 shadow-(--shadow-2) backdrop:bg-ink/30"
    >
      <form onSubmit={confirm} className="space-y-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="plan-action-title" className="font-hand text-2xl">
              {title}
            </h2>
            <p className="text-sm text-ink-2 wrap-anywhere">{plan.name}</p>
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

        {action === "settle" && (
          <>
            <p className="text-sm text-ink-2">{t.daftarSettleIntro}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="payoff-date">{t.daftarPayDate}</Label>
                <Input
                  id="payoff-date"
                  type="date"
                  required
                  max={today}
                  className="num h-11"
                  value={date}
                  onChange={(event) => { setDate(event.target.value); setError(null); }}
                />
              </div>
              {categories.length > 0 && (
                <div className="space-y-1.5">
                  <Label htmlFor="payoff-category">{t.daftarPayCategory}</Label>
                  <CategoryPicker
                    id="payoff-category"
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
              <div className="space-y-1.5 sm:col-span-2">
                <SpendingChannelPicker
                  id="payoff-channel"
                  label={t.daftarPayChannel}
                  unassignedLabel={settleData?.defaultChannelId == null ? t.unassigned : undefined}
                  value={selectedChannel}
                  disabled={!settleData || !channelData}
                  channels={channels}
                  onChange={(id) => { setChannelId(id); setError(null); }}
                />
              </div>
            </div>

            <dl className="space-y-1.5 rounded-sm border border-rule p-3 text-sm">
              <PreviewLine label={t.daftarSettleAmount}>
                {settleData ? <Money value={settleData.amount} lang={lang} /> : "…"}
              </PreviewLine>
              <PreviewLine label={t.daftarPayReserve}>
                {settleData ? (
                  <>
                    <Money value={settleData.reserveAfter} lang={lang} />{" "}
                    <span className="text-xs text-ink-2">
                      ({t.daftarBefore} <Money value={settleData.reserveBefore} lang={lang} />)
                    </span>
                  </>
                ) : "…"}
              </PreviewLine>
              <PreviewLine label={t.daftarPaySafe}>
                {settleData ? (
                  <>
                    <Money value={settleData.safeToSpendAfter.available} lang={lang} />{" "}
                    <span className="text-xs text-ink-2">
                      ({t.daftarBefore} <Money value={settleData.safeToSpendBefore.available} lang={lang} />)
                    </span>
                  </>
                ) : "…"}
              </PreviewLine>
            </dl>
            <p className="text-xs text-ink-2">{t.daftarSettleLocked}</p>
            {settleData && <RowList rows={settleData.allocations} t={t} lang={lang} />}
          </>
        )}

        {action === "cancel" && (
          <>
            <p className="text-sm text-ink-2">{t.daftarCancelIntro}</p>
            <dl className="space-y-1.5 rounded-sm border border-rule p-3 text-sm">
              <PreviewLine label={t.daftarCancelUnpaid}>
                {cancelData ? <Money value={cancelData.unpaidAmount} lang={lang} /> : "…"}
              </PreviewLine>
              <PreviewLine label={t.daftarCancelPaid}>
                {cancelData ? <Money value={cancelData.paidAmount} lang={lang} /> : "…"}
              </PreviewLine>
              <PreviewLine label={t.daftarCancelReserve}>
                {cancelData ? (
                  <>
                    <Money value={cancelData.reserveAfter} lang={lang} />{" "}
                    <span className="text-xs text-ink-2">
                      ({t.daftarBefore} <Money value={cancelData.reserveBefore} lang={lang} />)
                    </span>
                  </>
                ) : "…"}
              </PreviewLine>
            </dl>
            <div className="space-y-1.5">
              <Label htmlFor="cancel-reason">{t.daftarCancelReason}</Label>
              <Input
                id="cancel-reason"
                value={reason}
                maxLength={300}
                placeholder={t.daftarCancelReasonHint}
                onChange={(event) => { setReason(event.target.value); setError(null); }}
              />
            </div>
            {blocked && (
              <section role="alert" className="space-y-1 rounded-sm border border-rule bg-note/20 p-3 text-sm">
                <p className="font-medium text-margin">{t.daftarCancelBlocked}</p>
                <p className="num text-ink-2">
                  <bdi>{namedDate(blocked.date, lang)}</bdi> · <Money value={blocked.amount} lang={lang} />
                </p>
                <ul className="list-disc space-y-0.5 ps-5 text-ink-2">
                  <li>{t.daftarCancelBlockedEdit}</li>
                  <li>{t.daftarCancelBlockedUnlink}</li>
                  <li>{t.daftarCancelBlockedDelete}</li>
                </ul>
              </section>
            )}
            {cancelData && <RowList rows={cancelData.rows} t={t} lang={lang} />}
          </>
        )}

        {action === "restore" && (
          <>
            <p className="text-sm text-ink-2">{t.daftarRestoreIntro}</p>
            <dl className="space-y-1.5 rounded-sm border border-rule p-3 text-sm">
              <PreviewLine label={t.daftarRestoreUnpaid}>
                {restoreData ? <Money value={restoreData.unpaidAmount} lang={lang} /> : "…"}
              </PreviewLine>
              <PreviewLine label={t.daftarRestoreOverdue}>
                {restoreData ? <Money value={restoreData.overdueAmount} lang={lang} /> : "…"}
              </PreviewLine>
              <PreviewLine label={t.daftarRestoreReserve}>
                {restoreData ? (
                  <>
                    <Money value={restoreData.reserveAfter} lang={lang} />{" "}
                    <span className="text-xs text-ink-2">
                      ({t.daftarBefore} <Money value={restoreData.reserveBefore} lang={lang} />)
                    </span>
                  </>
                ) : "…"}
              </PreviewLine>
            </dl>
            {restoreData && <RowList rows={restoreData.rows} t={t} lang={lang} />}
          </>
        )}

        {action === "delete" && <p className="text-sm text-ink-2">{t.daftarDeleteIntro}</p>}

        {error && (
          <p role="alert" className="text-sm font-medium text-margin">
            {t[error]}
          </p>
        )}

        {(settlePreview.isError || cancelPreview.isError || restorePreview.isError) && (
          <p role="alert" className="text-sm font-medium text-margin">
            {t.daftarPreviewFailed}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="ghost" className="h-11" onClick={() => dialog.current?.close()}>
            {t.cancel}
          </Button>
          <Button
            type="submit"
            className="h-11"
            disabled={!canConfirm}
            aria-busy={busy}
          >
            {action === "settle" ? (
              <CircleCheck aria-hidden />
            ) : action === "cancel" ? (
              <Ban aria-hidden />
            ) : action === "restore" ? (
              <RotateCcw aria-hidden />
            ) : (
              <Trash2 aria-hidden />
            )}
            {action === "settle"
              ? t.daftarSettleConfirm
              : action === "cancel"
                ? t.daftarCancelConfirm
                : action === "restore"
                  ? t.daftarRestoreConfirm
                  : t.daftarDeleteConfirm}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
