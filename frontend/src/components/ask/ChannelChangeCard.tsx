"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { canConfirmChannelChange, type ChannelChangeAction } from "@/lib/channel-change-action";
import { confirmReviewedAction, reviewedActionKey } from "@/lib/reviewed-action";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { formatMoney } from "@masroof/domain/money";
import { useAppDispatch } from "@/store";
import { apiSlice } from "@/store/api";

type Snapshot = ChannelChangeAction["preview"]["before"];

function ChannelBalances({ snapshot, t, lang }: { snapshot: Snapshot; t: Dict; lang: Lang }) {
  return <div className="space-y-3 text-sm">
    <p className="break-words text-ink-2">{t.incomeReceivingChannel}: <bdi className="font-semibold text-ink">{snapshot.incomeReceivingChannel ?? t.unassigned}</bdi></p>
    <dl className="space-y-2">
    {snapshot.channels.map((channel) => <div key={channel.name} className="flex flex-wrap justify-between gap-2">
      <dt dir="auto" className="min-w-0 break-words">{channel.name}
        {channel.archived && <span className="ms-2 text-xs text-ink-2">{t.archived}</span>}
        {channel.name === snapshot.incomeReceivingChannel && <span className="ms-2 text-xs text-green">{t.incomeSourceBadge}</span>}
      </dt>
      <dd className="num font-semibold">{formatMoney(channel.remaining, lang)}</dd>
    </div>)}
    </dl>
    {snapshot.splits.map((split, index) => <div key={`${split.source}-${index}`} className="border-t border-rule pt-2">
      <p className="font-semibold">{t.incomeSplit} · <bdi>{split.source ?? t.unassigned}</bdi></p>
      <ul className="mt-1 space-y-1 text-ink-2">
        {split.destinations.map((destination, i) => <li key={`${destination.name}-${i}`} className="flex justify-between gap-2">
          <bdi>{destination.name ?? t.unassigned}</bdi>
          <span className="num">{split.mode === "percentage"
            ? new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en", { style: "percent", maximumFractionDigits: 2 }).format((destination.shareBasisPoints ?? 0) / 10000)
            : formatMoney(destination.flatAmount ?? 0, lang)}</span>
        </li>)}
      </ul>
      {split.allocation && <div className="mt-3 space-y-2 rounded-md bg-paper p-2">
        <p className="font-semibold">{t.splitCycleAllocation}</p>
        <dl className="space-y-1 text-ink-2">
          {split.allocation.destinations.map((destination, i) => <div key={`${destination.name}-${i}`} className="flex flex-wrap justify-between gap-2">
            <dt><bdi>{destination.name ?? t.unassigned}</bdi></dt>
            <dd className="num">{formatMoney(destination.applied, lang)}
              {destination.requested !== destination.applied && <span className="ms-2 text-xs">({t.requestedAmount} {formatMoney(destination.requested, lang)})</span>}
            </dd>
          </div>)}
          <div className="flex flex-wrap justify-between gap-2">
            <dt>{t.splitSourceRetained} · <bdi>{split.source ?? t.unassigned}</bdi></dt>
            <dd className="num">{formatMoney(split.allocation.sourceRetained, lang)}</dd>
          </div>
        </dl>
        <p className="text-xs text-ink-2">{t.splitRoundingHint}</p>
      </div>}
    </div>)}
  </div>;
}

/** Display the server-reviewed channel balances and apply the unchanged proposal. */
export function ChannelChangeCard({ action, t, lang, proposalId, initialStatus, onStatusChange, registerConfirm }: {
  action: ChannelChangeAction; t: Dict; lang: Lang; proposalId?: string;
  initialStatus?: "done" | "cancelled" | "undone";
  onStatusChange?: (status: "done" | "cancelled" | "undone") => void;
  registerConfirm?: (confirm: (() => void) | null) => void;
}) {
  const dispatch = useAppDispatch();
  const [status, setStatus] = useState<"open" | "saving" | "stale" | "done" | "cancelled" | "undone">(initialStatus ?? "open");
  const [error, setError] = useState(false);
  const busy = useRef(false);
  const requestId = useRef<string | null>(null);
  const ready = canConfirmChannelChange(action);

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
      requestId.current ??= reviewedActionKey(proposalId, "channels");
      if (await confirmReviewedAction(action, requestId.current) === "stale") {
        setStatus("stale");
        return;
      }
      dispatch(apiSlice.util.invalidateTags(["Channels", "Splits", "Dashboard", "Ledger", "Insights"]));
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
    <span className="font-medium text-green">{t.channelChangeSaved}</span>
    <Link href="/channels" className="font-bold text-blue underline underline-offset-4">{t.viewChannels}</Link>
  </div>;

  return <div className="torn paper-stock max-w-xl px-4 pt-4 pb-7 shadow-[var(--shadow-2)] sm:px-5">
    <section className="space-y-4" aria-label={t.channelChangeReview}>
      <h2 className="kicker">{t.channelChangeReview}</h2>
      {ready && <>
        <p className="text-sm text-ink-2">{t.channelChangeHint}</p>
        {(action.input.operation === "save_split" || action.input.operation === "delete_split") &&
          <p className="text-sm text-ink-2">{t.splitRecurringReviewHint}</p>}
        <p className="text-sm font-semibold">{(action.input.operation === "save_split" || action.input.operation === "delete_split") && `${t.splitAffectedDate} · `}{localDigits(action.preview.date, lang)}</p>
        {([ [t.daftarBefore, action.preview.before, action.preview.transferBefore],
          [t.daftarAfter, action.preview.after, action.preview.transferAfter] ] as const).map(([label, snapshot, transfer]) =>
          <div key={label} className="rounded-md border border-rule p-3">
            <h3 className="mb-2 font-semibold">{label}</h3>
            {transfer && <p className="mb-3 break-words text-sm text-ink-2">
              <bdi>{transfer.from}</bdi> → <bdi>{transfer.to}</bdi> · {formatMoney(transfer.amount, lang)} · {localDigits(transfer.date, lang)}
              {transfer.note && <span dir="auto" className="block">{transfer.note}</span>}
            </p>}
            <ChannelBalances snapshot={snapshot} t={t} lang={lang} />
          </div>)}
        {action.preview.otherCycles.map((cycle) => <div key={cycle.date} className="space-y-2 rounded-md border border-rule p-3">
          <h3 className="font-semibold">{t.payCycle} · {localDigits(cycle.date, lang)}</h3>
          {([[t.daftarBefore, cycle.before], [t.daftarAfter, cycle.after]] as const).map(([label, snapshot]) => <div key={label} className="space-y-2">
            <h4 className="font-semibold">{label}</h4><ChannelBalances snapshot={snapshot} t={t} lang={lang} />
          </div>)}
        </div>)}
      </>}
      {!ready && <p role="alert" className="text-sm text-destructive">{t.debtProposalChanged}</p>}
      {status === "stale" && <p role="alert" className="text-sm text-destructive">{t.debtProposalChanged}</p>}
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
