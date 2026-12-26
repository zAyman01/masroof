"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { canConfirmFinancialAction, type FinancialAction } from "@/lib/financial-action";
import { apiFetch } from "@/lib/api";
import type { CategoryOption } from "@/lib/category-options";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { formatMoney } from "@masroof/domain/money";
import { useAppDispatch } from "@/store";
import { apiSlice } from "@/store/api";

/** Review a financial proposal without changing its server-reviewed values. */
export function FinancialActionCard({ action, t, lang, proposalId, initialStatus, onStatusChange, registerConfirm }: {
  action: FinancialAction;
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  today: string;
  proposalId?: string;
  initialStatus?: "done" | "cancelled" | "undone";
  onStatusChange?: (status: "done" | "cancelled" | "undone") => void;
  registerConfirm?: (confirm: (() => void) | null) => void;
}) {
  const dispatch = useAppDispatch();
  const [status, setStatus] = useState<"open" | "saving" | "stale" | "done" | "cancelled" | "undone">(initialStatus ?? "open");
  const [error, setError] = useState(false);
  const busy = useRef(false);
  const requestId = useRef<string | null>(null);
  const detailsReady = canConfirmFinancialAction(action);

  async function confirm() {
    if (busy.current || status !== "open" || !detailsReady) return;
    busy.current = true;
    setError(false);
    setStatus("saving");
    try {
      if (!requestId.current) {
        const storageKey = proposalId ? `masroof:financial-confirmation:${proposalId}` : null;
        let saved: string | null = null;
        try { saved = storageKey ? localStorage.getItem(storageKey) : null; } catch { /* Storage may be unavailable. */ }
        requestId.current = saved && /^[0-9a-f-]{36}$/i.test(saved) ? saved : crypto.randomUUID();
        try { if (storageKey) localStorage.setItem(storageKey, requestId.current); } catch { /* Keep the key for this session. */ }
      }
      const response = await apiFetch("/api/assistant-actions/confirm", {
        method: "POST",
        headers: { "content-type": "application/json", "Idempotency-Key": requestId.current },
        body: JSON.stringify(action),
      });
      if (response.status === 409) {
        setStatus("stale");
        return;
      }
      if (!response.ok) throw new Error("Confirmation failed");
      const result = await response.json() as { ok?: boolean };
      if (!result.ok) throw new Error("Confirmation failed");
      dispatch(apiSlice.util.invalidateTags(["Debts", "Dashboard", "Ledger", "Channels", "Insights", "Splits", "Installments"]));
      setStatus("done");
      onStatusChange?.("done");
    } catch {
      setStatus("open");
      setError(true);
    } finally {
      busy.current = false;
    }
  }

  useEffect(() => {
    // Financial proposals require an explicit button press after reviewing the details.
    registerConfirm?.(null);
    return () => registerConfirm?.(null);
  }, [registerConfirm]);

  if (status === "cancelled" || status === "undone") {
    return <p role="status" className="text-sm text-ink-2">{status === "cancelled" ? t.actionCancelled : t.actionRestored}</p>;
  }
  if (status === "done") {
    return <div role="status" className="flex flex-wrap items-center gap-3 text-sm">
      <span className="font-medium text-green">{action.kind === "create_debt" ? t.debtSaved : t.debtPaySaved}</span>
      <Link href="/daftar" className="font-bold text-blue underline underline-offset-4">{t.debtProposalView}</Link>
    </div>;
  }

  const rows: Array<[string, string]> = action.kind === "create_debt" ? [
    [t.debtName, action.name],
    [t.debtAmount, formatMoney(action.originalAmount, lang)],
    ...(action.notes ? [[t.note, action.notes] as [string, string]] : []),
    ...(action.repayByDate ? [[t.debtRepayBy, localDigits(action.repayByDate, lang)] as [string, string]] : []),
  ] : [
    [t.debtName, action.debtName],
    [t.debtPayAmount, formatMoney(action.amount, lang)],
    [t.debtPayDate, localDigits(action.date, lang)],
    [t.debtPayCategory, lang === "ar" ? action.categoryNameAr : action.categoryNameEn],
    [t.debtPayChannel, action.channelName ?? t.unassigned],
    [t.debtTotalOwed, formatMoney(action.remainingBefore, lang)],
    [t.debtPayLeftAfter, formatMoney(action.remainingBefore - action.amount, lang)],
  ];

  return <div className="torn paper-stock max-w-xl px-4 pt-4 pb-7 shadow-[var(--shadow-2)] sm:px-5">
    <section className="space-y-4" aria-label={action.kind === "create_debt" ? t.debtProposalCreate : t.debtPayTitle}>
      <h2 className="kicker">{action.kind === "create_debt" ? t.debtProposalCreate : t.debtPayTitle}</h2>
      <p className="text-sm text-ink-2">{t.confirmIntro}</p>
      <dl className="space-y-2 rounded-md border border-dashed border-rule bg-paper-2/60 p-3 text-sm">
        {rows.map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-2">
          <dt className="text-ink-2">{label}</dt><dd dir="auto" className="font-semibold text-ink">{value}</dd>
        </div>)}
      </dl>
      {action.kind === "pay_debt" && action.safeToSpendBefore && action.safeToSpendAfter && <dl className="space-y-2 text-sm">
        {([
          [t.debtPaySafe, action.safeToSpendBefore.available, action.safeToSpendAfter.available],
          [t.tryDay, action.safeToSpendBefore.safePerDay, action.safeToSpendAfter.safePerDay],
        ] as const).map(([label, before, after]) => <div key={label} className="flex flex-wrap justify-between gap-2">
          <dt className="text-ink-2">{label}</dt>
          <dd className="num font-semibold"><span>{formatMoney(before, lang)}</span> → <span>{formatMoney(after, lang)}</span></dd>
        </div>)}
      </dl>}
      {status === "stale" && <p role="alert" className="text-sm text-destructive">{t.debtProposalChanged}</p>}
      {!detailsReady && <p role="alert" className="text-sm text-destructive">{t.debtProposalUnavailable}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{t.debtProposalUncertain}</p>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row">
        <Button type="button" variant="outline" className="h-11 sm:w-32" disabled={status === "saving" || error} onClick={() => {
          setStatus("cancelled");
          onStatusChange?.("cancelled");
        }}>{t.cancel}</Button>
        <Button type="button" className="h-11 text-base sm:flex-1" disabled={status !== "open" || !detailsReady} aria-busy={status === "saving"} onClick={() => void confirm()}>
          <CheckIcon className="size-4" aria-hidden />{status === "saving" ? t.actionApplying : t.actionConfirmApply}
        </Button>
      </div>
    </section>
  </div>;
}
