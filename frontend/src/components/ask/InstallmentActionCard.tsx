"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmReviewedAction, reviewedActionKey } from "@/lib/reviewed-action";
import { canConfirmInstallmentAction, type InstallmentAction, type InstallmentPlanSnapshot } from "@/lib/installment-action";
import { localDigits, shortDate, type Dict, type Lang } from "@/lib/i18n";
import { formatMoney } from "@masroof/domain/money";
import { useAppDispatch } from "@/store";
import { apiSlice } from "@/store/api";

/** The same schedule and purchase facts are shown for both sides of an edit. */
export function InstallmentSnapshot({ snapshot: s, t, lang, gameyaFrequency }: {
  snapshot: InstallmentPlanSnapshot; t: Dict; lang: Lang; gameyaFrequency?: "weekly" | "monthly";
}) {
  const money = (n: number) => formatMoney(n, lang);
  const date = (d: string) => shortDate(d, lang);
  const rows: [string, string][] = [
    [t.daftarPlanName, s.name],
    [t.daftarPlanCategory, lang === "ar" ? s.categoryNameAr : s.categoryNameEn],
    [gameyaFrequency ? t.gameyaAmount : t.daftarPlanAmount, money(s.monthlyAmount)],
    [t.daftarPlanNextDue, date(s.nextDueDate)],
    ...(gameyaFrequency === "weekly" ? [] : [[t.installmentAnchorDay, localDigits(s.anchorDay, lang)] as [string, string]]),
    [t.daftarPlanCount, localDigits(s.paymentCount, lang)],
    [t.daftarScheduleTotal, money(s.totalAmount)],
  ];
  if (s.provider) rows.push([t.daftarProvider, s.provider]);
  if (s.purchaseDate) rows.push([t.daftarPurchaseDate, date(s.purchaseDate)]);
  if (s.cashPrice !== null) rows.push([t.daftarCashPrice, money(s.cashPrice)]);
  if (s.financedAmount !== null) rows.push([t.daftarFinancedAmount, money(s.financedAmount)]);
  if (s.downPaymentAmount !== null) rows.push([t.daftarDownPayment, money(s.downPaymentAmount)]);
  if (s.downPaymentDate) rows.push([t.daftarDownPaymentDate, date(s.downPaymentDate)]);
  if (s.priorCount !== null) rows.push([t.daftarPriorCount, localDigits(s.priorCount, lang)]);
  if (s.priorAmount !== null) rows.push([t.daftarPriorAmount, money(s.priorAmount)]);
  if (s.priorLastPaidDate) rows.push([t.daftarPriorLastPaid, date(s.priorLastPaidDate)]);
  if (s.notes) rows.push([t.daftarNotes, s.notes]);
  return <div className="space-y-3">
    <dl className="space-y-2 text-sm">
      {rows.map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-2">
        <dt className="text-ink-2">{label}</dt><dd dir="auto" className="font-semibold text-ink">{value}</dd>
      </div>)}
    </dl>
    <details className="text-sm">
      <summary className="cursor-pointer font-semibold text-blue">{t.daftarReviewTitle}</summary>
      <ol className="mt-2 max-h-64 space-y-2 overflow-y-auto">
        {s.rows.map((row, i) => <li key={row.id ?? `new-${i}`} className="flex flex-wrap justify-between gap-2 border-b border-rule py-1">
          <span>{localDigits(i + 1, lang)}. {date(row.dueDate)}</span>
          <span className="num">{money(row.plannedAmount)}
            {row.paidAmount > 0 && <span className="text-ink-2"> · {t.daftarPaidPart} {money(row.paidAmount)}</span>}
          </span>
        </li>)}
      </ol>
    </details>
  </div>;
}

/** Confirm only the server-reviewed plan. Retries reuse the same request key. */
export function InstallmentActionCard({ action, t, lang, proposalId, initialStatus, onStatusChange, registerConfirm }: {
  action: InstallmentAction; t: Dict; lang: Lang; proposalId?: string;
  initialStatus?: "done" | "cancelled" | "undone";
  onStatusChange?: (status: "done" | "cancelled" | "undone") => void;
  registerConfirm?: (confirm: (() => void) | null) => void;
}) {
  const dispatch = useAppDispatch();
  const [status, setStatus] = useState<"open" | "saving" | "stale" | "done" | "cancelled" | "undone">(initialStatus ?? "open");
  const [error, setError] = useState(false);
  const busy = useRef(false);
  const requestId = useRef<string | null>(null);
  const ready = canConfirmInstallmentAction(action);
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
      requestId.current ??= reviewedActionKey(proposalId, "installment");
      if (await confirmReviewedAction(action, requestId.current) === "stale") { setStatus("stale"); return; }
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
    <span className="font-medium text-green">{t.daftarPlanSaved}</span>
    <Link href="/daftar" className="font-bold text-blue underline underline-offset-4">{t.daftarOpen}</Link>
  </div>;

  const title = action.kind === "create_installment_plan" ? t.installmentProposalCreate : t.installmentProposalEdit;
  return <div className="torn paper-stock max-w-xl px-4 pt-4 pb-7 shadow-[var(--shadow-2)] sm:px-5">
    <section className="space-y-4" aria-label={title}>
      <h2 className="kicker">{title}</h2>
      <p className="text-sm text-ink-2">{t.daftarReviewHint}</p>
      {ready && <>
        {action.preview.before && <details className="rounded-md border border-rule p-3">
          <summary className="cursor-pointer font-semibold">{t.daftarBefore}</summary>
          <div className="mt-3"><InstallmentSnapshot snapshot={action.preview.before} t={t} lang={lang} /></div>
        </details>}
        <div className="rounded-md border border-dashed border-rule bg-paper-2/60 p-3">
          {action.preview.before && <h3 className="mb-3 font-semibold">{t.daftarAfter}</h3>}
          <InstallmentSnapshot snapshot={action.preview.after} t={t} lang={lang} />
        </div>
      </>}
      {status === "stale" && <p role="alert" className="text-sm text-destructive">{t.daftarErrChanged}</p>}
      {!ready && <p role="alert" className="text-sm text-destructive">{t.daftarPreviewFailed}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{t.debtProposalUncertain}</p>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row">
        <Button type="button" variant="outline" className="h-11 sm:w-32" disabled={status === "saving" || error} onClick={() => {
          setStatus("cancelled"); onStatusChange?.("cancelled");
        }}>{t.cancel}</Button>
        <Button type="button" className="h-11 text-base sm:flex-1" disabled={status !== "open" || !ready} aria-busy={status === "saving"} onClick={() => void confirm()}>
          <CheckIcon className="size-4" aria-hidden />{status === "saving" ? t.actionApplying : t.actionConfirmApply}
        </Button>
      </div>
    </section>
  </div>;
}
