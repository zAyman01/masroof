"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@masroof/domain/money";
import { canConfirmInstallmentPayment, type InstallmentPaymentAction } from "@/lib/installment-payment-action";
import { confirmReviewedAction, reviewedActionKey } from "@/lib/reviewed-action";
import { catName, type CategoryOption } from "@/lib/category-options";
import { rowStatusKey } from "@/lib/installments";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { useAppDispatch } from "@/store";
import { apiSlice } from "@/store/api";

/** Display the server-reviewed payment and its effects before applying it. */
export function InstallmentPaymentCard({ action, t, lang, categories, proposalId, initialStatus, onStatusChange, registerConfirm }: {
  action: InstallmentPaymentAction; t: Dict; lang: Lang; categories: CategoryOption[]; proposalId?: string;
  initialStatus?: "done" | "cancelled" | "undone";
  onStatusChange?: (status: "done" | "cancelled" | "undone") => void;
  registerConfirm?: (confirm: (() => void) | null) => void;
}) {
  const dispatch = useAppDispatch();
  const [status, setStatus] = useState<"open" | "saving" | "stale" | "done" | "cancelled" | "undone">(initialStatus ?? "open");
  const [error, setError] = useState(false);
  const busy = useRef(false);
  const requestId = useRef<string | null>(null);
  const ready = canConfirmInstallmentPayment(action);
  const linking = action.kind === "link_installment_expense";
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
      requestId.current ??= reviewedActionKey(proposalId, "installment-payment");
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
    <span className="font-medium text-green">{linking ? t.daftarLinkSaved : t.daftarPaySaved}</span>
    <Link href="/daftar" className="font-bold text-blue underline underline-offset-4">{t.daftarOpen}</Link>
  </div>;

  const title = linking ? t.daftarLinkTitle : t.daftarPaymentTitle;
  const p = action.preview;
  const money = (n: number) => formatMoney(n, lang);
  const categoryId = ready ? (linking ? action.preview.expense.categoryId : action.input.categoryId) : undefined;
  const channelId = ready ? (linking ? action.preview.expense.spendingChannelId : action.input.spendingChannelId) : undefined;
  const category = categories.find((c) => c.id === categoryId);
  const categoryName = (lang === "ar" ? action.categoryNameAr : action.categoryNameEn) ||
    (category ? catName(category, lang) : localDigits(categoryId ?? "", lang));
  const channelName = channelId === null ? t.unassigned : action.channelName || localDigits(channelId ?? "", lang);
  const rows: [string, string][] = ready ? [
    [t.daftarPlanName, p.planName],
    [t.daftarPayRow, localDigits(p.dueDate, lang)],
    [t.daftarPayAmount, money(p.amount)],
    [t.daftarPayDate, localDigits(p.date, lang)],
    [t.payCycle, `${localDigits(p.cycle.start, lang)} – ${localDigits(p.cycle.end, lang)}`],
    [t.daftarPayCategory, categoryName],
    [t.daftarPayChannel, channelName],
  ] : [];
  if (linking && ready) {
    const expense = action.preview.expense;
    if (expense.merchantNorm || expense.note) rows.push([t.daftarLinkSelected, [expense.merchantNorm, expense.note].filter(Boolean).join(" · ")]);
  }

  return <div className="torn paper-stock max-w-xl px-4 pt-4 pb-7 shadow-[var(--shadow-2)] sm:px-5">
    <section className="space-y-4" aria-label={title}>
      <h2 className="kicker">{title}</h2>
      <p className="text-sm text-ink-2">{linking ? t.daftarLinkChannelKept : t.confirmIntro}</p>
      {ready && <>
        <dl className="space-y-2 rounded-md border border-dashed border-rule bg-paper-2/60 p-3 text-sm">
          {rows.map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-2">
            <dt className="text-ink-2">{label}</dt><dd dir="auto" className="font-semibold text-ink">{value}</dd>
          </div>)}
        </dl>
        <dl className="space-y-2 text-sm">
          {([
            [t.daftarPayRowLeft, p.unpaidBefore, p.unpaidAfter],
            [t.daftarPayRemainingAfter, p.remainingAmountBefore, p.remainingAmountAfter],
            [t.daftarPayReserve, p.reserveBefore, p.reserveAfter],
            [t.daftarPaySafe, p.safeToSpendBefore.available, p.safeToSpendAfter.available],
            [t.tryDay, p.safeToSpendBefore.safePerDay, p.safeToSpendAfter.safePerDay],
          ] as const).map(([label, before, after]) => <div key={label} className="flex flex-wrap justify-between gap-2">
            <dt className="text-ink-2">{label}</dt>
            <dd className="num font-semibold"><span>{money(before)}</span> → <span>{money(after)}</span></dd>
          </div>)}
          <div className="flex flex-wrap justify-between gap-2"><dt className="text-ink-2">{t.daftarPayRowAfter}</dt>
            <dd className="font-semibold">{t[rowStatusKey(p.rowStatusAfter)]}</dd></div>
        </dl>
      </>}
      {status === "stale" && <p role="alert" className="text-sm text-destructive">{t.daftarErrChanged}</p>}
      {!ready && <p role="alert" className="text-sm text-destructive">{t.daftarPreviewFailed}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{t.debtProposalUncertain}</p>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row">
        <Button type="button" variant="outline" className="h-11 sm:w-32" disabled={status === "saving" || error} onClick={() => {
          setStatus("cancelled"); onStatusChange?.("cancelled");
        }}>{t.cancel}</Button>
        <Button type="button" className="h-11 text-base sm:flex-1" disabled={status !== "open" || !ready} aria-busy={status === "saving"} onClick={() => void confirm()}>
          <CheckIcon className="size-4" aria-hidden />{status === "saving" ? t.actionApplying : linking ? t.daftarLinkConfirm : t.daftarPayConfirm}
        </Button>
      </div>
    </section>
  </div>;
}
