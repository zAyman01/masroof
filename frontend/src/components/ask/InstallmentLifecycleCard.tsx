"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { canConfirmInstallmentLifecycle, type InstallmentLifecycleAction } from "@/lib/installment-lifecycle-action";
import { confirmReviewedAction, reviewedActionKey } from "@/lib/reviewed-action";
import { catName, type CategoryOption } from "@/lib/category-options";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { formatMoney } from "@masroof/domain/money";
import { useAppDispatch } from "@/store";
import { apiSlice, useSpendingChannelsQuery } from "@/store/api";

/** Review the effects of a payoff, cancellation or restoration before confirming. */
export function InstallmentLifecycleCard({ action, t, lang, categories, proposalId, initialStatus, onStatusChange, registerConfirm }: {
  action: InstallmentLifecycleAction; t: Dict; lang: Lang; categories: CategoryOption[]; proposalId?: string;
  initialStatus?: "done" | "cancelled" | "undone";
  onStatusChange?: (status: "done" | "cancelled" | "undone") => void;
  registerConfirm?: (confirm: (() => void) | null) => void;
}) {
  const dispatch = useAppDispatch();
  const [status, setStatus] = useState<"open" | "saving" | "stale" | "done" | "cancelled" | "undone">(initialStatus ?? "open");
  const [error, setError] = useState(false);
  const busy = useRef(false);
  const requestId = useRef<string | null>(null);
  const { data: channels } = useSpendingChannelsQuery({}, { skip: action.kind !== "settle_installment_plan" });
  const ready = canConfirmInstallmentLifecycle(action);
  const settling = action.kind === "settle_installment_plan";
  const cancelling = action.kind === "cancel_installment_plan";
  const title = settling ? t.daftarSettleTitle : cancelling ? t.daftarCancelTitle : t.daftarRestoreTitle;
  const intro = settling ? t.daftarSettleIntro : cancelling ? t.daftarCancelIntro : t.daftarRestoreIntro;
  const saved = settling ? t.daftarSettleSaved : cancelling ? t.daftarCancelSaved : t.daftarRestoreSaved;
  const confirmLabel = settling ? t.daftarSettleConfirm : cancelling ? t.daftarCancelConfirm : t.daftarRestoreConfirm;
  const money = (n: number) => formatMoney(n, lang);
  const blocked = action.kind === "cancel_installment_plan" ? action.preview?.blocked : null;

  useEffect(() => {
    registerConfirm?.(null);
    return () => registerConfirm?.(null);
  }, [registerConfirm]);

  async function confirm() {
    if (busy.current || status !== "open" || !ready) return;
    busy.current = true;
    setError(false);
    setStatus("saving");
    try {
      requestId.current ??= reviewedActionKey(proposalId, "installment-lifecycle");
      if (await confirmReviewedAction(action, requestId.current) === "stale") {
        setStatus("stale");
        return;
      }
      dispatch(apiSlice.util.invalidateTags(["Installments", "Dashboard", "Ledger", "Channels", "Insights"]));
      setStatus("done");
      onStatusChange?.("done");
    } catch {
      setStatus("open");
      setError(true);
    } finally { busy.current = false; }
  }

  if (status === "cancelled" || status === "undone") {
    return <p role="status" className="text-sm text-ink-2">{status === "cancelled" ? t.actionCancelled : t.actionRestored}</p>;
  }
  if (status === "done") return <div role="status" className="flex flex-wrap gap-3 text-sm">
    <span className="font-medium text-green">{saved}</span>
    <Link href="/daftar" className="font-bold text-blue underline underline-offset-4">{t.daftarOpen}</Link>
  </div>;

  const details: [string, string][] = [];
  const effects: [string, number, number][] = [];
  const rows = ready ? (action.kind === "settle_installment_plan" ? action.preview.allocations : action.preview.rows) : [];
  if (ready) {
    const p = action.preview;
    details.push([t.daftarPlanName, p.planName]);
    if (action.kind === "settle_installment_plan") {
      const category = categories.find((c) => c.id === action.input.categoryId);
      const channel = channels?.spendingChannels.find((c) => c.id === action.input.spendingChannelId);
      details.push([t.daftarSettleAmount, money(action.input.amount)],
        [t.daftarPayDate, localDigits(action.input.date, lang)],
        [t.daftarPayCategory, category ? catName(category, lang) : localDigits(action.input.categoryId, lang)],
        [t.daftarPayChannel, action.input.spendingChannelId === null ? t.unassigned : channel?.kindName ?? localDigits(action.input.spendingChannelId, lang)]);
    } else if (action.kind === "cancel_installment_plan") {
      details.push([t.daftarCancelUnpaid, money(action.preview.unpaidAmount)],
        [t.daftarCancelPaid, money(action.preview.paidAmount)]);
      if (action.input.reason) details.push([t.daftarCancelReason, action.input.reason]);
    } else {
      details.push([t.daftarRestoreUnpaid, money(action.preview.unpaidAmount)],
        [t.daftarRestoreOverdue, money(action.preview.overdueAmount)]);
    }
    effects.push([t.daftarPayReserve, p.reserveBefore, p.reserveAfter],
      [t.daftarPaySafe, p.safeToSpendBefore.available, p.safeToSpendAfter.available],
      [t.tryDay, p.safeToSpendBefore.safePerDay, p.safeToSpendAfter.safePerDay]);
  }
  return <div className="torn paper-stock max-w-xl px-4 pt-4 pb-7 shadow-[var(--shadow-2)] sm:px-5">
    <section className="space-y-4" aria-label={title}>
      <h2 className="kicker">{title}</h2>
      <p className="text-sm text-ink-2">{intro}</p>
      {ready && <>
        <dl className="space-y-2 rounded-md border border-dashed border-rule bg-paper-2/60 p-3 text-sm">
          {details.map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-2">
            <dt className="text-ink-2">{label}</dt><dd dir="auto" className="font-semibold text-ink">{value}</dd>
          </div>)}
        </dl>
        <dl className="space-y-2 text-sm">
          {effects.map(([label, before, after]) => <div key={label} className="flex flex-wrap justify-between gap-2">
            <dt className="text-ink-2">{label}</dt>
            <dd className="num font-semibold"><span>{money(before)}</span> → <span>{money(after)}</span></dd>
          </div>)}
        </dl>
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-blue">{t.daftarReviewTitle}</summary>
          <ol className="mt-2 space-y-2">
            {rows.map((row) => <li key={row.rowId} className="flex flex-wrap justify-between gap-2 border-b border-rule py-1">
              <span>{t.daftarPayRow} {localDigits(row.sequence, lang)} · {localDigits(row.dueDate, lang)}</span>
              <span className="num">{money(row.unpaid)}</span>
            </li>)}
          </ol>
        </details>
      </>}
      {status === "stale" && <p role="alert" className="text-sm text-destructive">{t.daftarErrChanged}</p>}
      {blocked ? <p role="alert" className="text-sm text-destructive">{t.daftarCancelBlocked}</p> :
        !ready && <p role="alert" className="text-sm text-destructive">{t.daftarPreviewFailed}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{t.debtProposalUncertain}</p>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row">
        <Button type="button" variant="outline" className="h-11 sm:w-32" disabled={status === "saving" || error} onClick={() => {
          setStatus("cancelled"); onStatusChange?.("cancelled");
        }}>{t.cancel}</Button>
        <Button type="button" className="h-11 text-base sm:flex-1" disabled={status !== "open" || !ready} aria-busy={status === "saving"} onClick={() => void confirm()}>
          <CheckIcon className="size-4" aria-hidden />{status === "saving" ? t.actionApplying : confirmLabel}
        </Button>
      </div>
    </section>
  </div>;
}
