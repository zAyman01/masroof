"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InstallmentSnapshot } from "@/components/ask/InstallmentActionCard";
import { canConfirmGameyaAction, type GameyaAction } from "@/lib/gameya-action";
import { confirmReviewedAction, reviewedActionKey } from "@/lib/reviewed-action";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { formatMoney } from "@masroof/domain/money";
import { useAppDispatch } from "@/store";
import { apiSlice } from "@/store/api";

/** Show the reviewed circle or payout before submitting the unchanged proposal. */
export function GameyaActionCard({ action, t, lang, proposalId, initialStatus, onStatusChange, registerConfirm }: {
  action: GameyaAction; t: Dict; lang: Lang; proposalId?: string;
  initialStatus?: "done" | "cancelled" | "undone";
  onStatusChange?: (status: "done" | "cancelled" | "undone") => void;
  registerConfirm?: (confirm: (() => void) | null) => void;
}) {
  const dispatch = useAppDispatch();
  const [status, setStatus] = useState<"open" | "saving" | "stale" | "done" | "cancelled" | "undone">(initialStatus ?? "open");
  const [error, setError] = useState(false);
  const busy = useRef(false);
  const requestId = useRef<string | null>(null);
  const ready = canConfirmGameyaAction(action);
  const creating = action.kind === "create_gameya";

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
      requestId.current ??= reviewedActionKey(proposalId, "gameya");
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
    } finally {
      busy.current = false;
    }
  }

  if (status === "cancelled" || status === "undone") {
    return <p role="status" className="text-sm text-ink-2">{status === "cancelled" ? t.actionCancelled : t.actionRestored}</p>;
  }
  if (status === "done") return <div role="status" className="flex flex-wrap gap-3 text-sm">
    <span className="font-medium text-green">{creating ? t.gameyaProposalCreated
      : action.kind === "complete_gameya_payout" ? t.gameyaProposalCompleted : t.gameyaProposalRecorded}</span>
    <Link href="/daftar?tab=gameya" className="font-bold text-blue underline underline-offset-4">{t.daftarOpen}</Link>
  </div>;

  const title = creating ? t.gameyaNew : action.kind === "complete_gameya_payout"
    ? action.input?.action === "correct" ? t.gameyaCorrect
      : action.preview?.expectedGross != null && action.preview.grossReceived < action.preview.expectedGross
        ? t.gameyaShort : t.gameyaComplete
    : t.gameyaPayout;
  const money = (amount: number) => formatMoney(amount, lang);
  const details: [string, string][] = [];
  if (ready && action.kind === "create_gameya") {
    const p = action.preview.after;
    details.push([t.gameyaFrequency, p.frequency === "weekly" ? t.gameyaWeekly : t.gameyaMonthly],
      [t.gameyaExpectedLabel, p.expectedGross === null ? t.gameyaUnknown : money(p.expectedGross)]);
    if (p.turnDate) details.push([t.gameyaTurnLabel, localDigits(p.turnDate, lang)]);
  }
  if (ready && action.kind === "record_gameya_payout") {
    const p = action.preview;
    details.push([t.gameyaName, p.planName], [t.daftarPayDate, localDigits(p.date, lang)],
      [t.gameyaCash, money(p.amount)], [t.daftarPayChannel, p.spendingChannelId === null
        ? t.unassigned : p.channelName ?? localDigits(p.spendingChannelId, lang)],
      [t.gameyaWithheld, money(p.withheldAmount)],
      [t.gameyaExpectedLabel, p.expectedGross === null ? t.gameyaUnknown : money(p.expectedGross)],
      [t.gameyaProposalGrossBefore, money(p.grossBefore)], [t.gameyaProposalGrossAfter, money(p.grossAfter)]);
    if (p.withheldDueDate) details.push([t.gameyaChooseRow, localDigits(p.withheldDueDate, lang)]);
    details.push([t.gameyaProposalReceiptStatus, p.receivedAfter ? t.gameyaReceived : t.gameyaProposalPending]);
  }
  if (ready && action.kind === "complete_gameya_payout") {
    const p = action.preview;
    details.push([t.gameyaName, p.planName], [t.gameyaGross, money(p.grossReceived)],
      [t.gameyaExpectedLabel, p.expectedGross === null ? t.gameyaUnknown : money(p.expectedGross)]);
    if (action.input.action === "correct") {
      details.push([t.gameyaProposalExpectedAfter, p.expectedGrossAfter === null ? t.gameyaUnknown : money(p.expectedGrossAfter)]);
    }
    details.push([t.gameyaProposalReceiptStatus, p.receivedAfter ? t.gameyaReceived : t.gameyaProposalPending]);
  }
  return <div className="torn paper-stock max-w-xl px-4 pt-4 pb-7 shadow-[var(--shadow-2)] sm:px-5">
    <section className="space-y-4" aria-label={title}>
      <h2 className="kicker">{title}</h2>
      <p className="text-sm text-ink-2">{t.confirmIntro}</p>
      {ready && <>
        {action.kind === "create_gameya" && <InstallmentSnapshot snapshot={action.preview.after} t={t} lang={lang}
          gameyaFrequency={action.preview.after.frequency} />}
        <dl className="space-y-2 rounded-md border border-dashed border-rule bg-paper-2/60 p-3 text-sm">
          {details.map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-2">
            <dt className="text-ink-2">{label}</dt><dd dir="auto" className="font-semibold text-ink">{value}</dd>
          </div>)}
        </dl>
      </>}
      {status === "stale" && <p role="alert" className="text-sm text-destructive">{t.daftarErrChanged}</p>}
      {!ready && <p role="alert" className="text-sm text-destructive">{t.daftarPreviewFailed}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{t.debtProposalUncertain}</p>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row">
        <Button type="button" variant="outline" className="h-11 sm:w-32" disabled={status === "saving" || error} onClick={() => {
          setStatus("cancelled"); onStatusChange?.("cancelled");
        }}>{t.cancel}</Button>
        <Button type="button" className="h-11 text-base sm:flex-1" disabled={status !== "open" || !ready}
          aria-busy={status === "saving"} onClick={() => void confirm()}>
          <CheckIcon className="size-4" aria-hidden />{status === "saving" ? t.actionApplying : t.actionConfirmApply}
        </Button>
      </div>
    </section>
  </div>;
}
