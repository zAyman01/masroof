"use client";

import { useEffect, useRef, useState } from "react";
import { PencilLine, X } from "lucide-react";
import { toast } from "sonner";
import { Money } from "@/components/Money";
import { SpendingChannelPicker } from "@/components/SpendingChannelPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import type { Dict, DictKey, Lang } from "@/lib/i18n";
import {
  useDeleteDebtReceiptMutation,
  useEditDebtReceiptMutation,
  useRecordDebtReceiptMutation,
  useSpendingChannelsQuery,
} from "@/store/api";
import type { DebtReceiptDto, EditDebtReceiptBody, PersonalDebtDto } from "@/services/debts";

/**
 * Bottom sheet for the one Borrowed-Money Receipt of a debt: the actual cash received, its date,
 * the channel it arrived in and an optional note.
 *
 * Recording it is a distinct channel inflow, never income: the debt, its repayments, the income
 * totals, the Income Split and Safe-to-Spend stay exactly as they are. Editing or deleting it
 * replays both Pay Cycles, so a change that would leave a channel short is refused with nothing
 * changed. A new receipt can be undone from the toast; a deleted one is restored from the card.
 */
export function DebtReceiptSheet({
  debt,
  receipt,
  defaultChannelId,
  date: today,
  t,
  lang,
  onClose,
}: {
  debt: PersonalDebtDto;
  /** The receipt being corrected; absent when a new one is recorded. */
  receipt?: DebtReceiptDto;
  /** The channel a new receipt lands in by default. */
  defaultChannelId: number | null;
  date: string;
  t: Dict;
  lang: Lang;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [amountText, setAmountText] = useState(() =>
    piastersToEgpText(receipt?.amount ?? debt.originalAmount),
  );
  const [date, setDate] = useState(receipt?.date ?? today);
  // An existing receipt keeps exactly the channel it was recorded with, even when that channel
  // is archived or the receipt is Unassigned and channels exist by now: the default is only for
  // a new receipt, and an edit never changes a field the user did not touch.
  const [channelId, setChannelId] = useState<number | null>(receipt ? receipt.channelId : defaultChannelId);
  const [note, setNote] = useState(receipt?.note ?? "");
  const [error, setError] = useState<DictKey | null>(null);
  const [requestId] = useState(() =>
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `receipt-${Date.now()}`,
  );
  const [record, { isLoading: recording }] = useRecordDebtReceiptMutation();
  const [edit, { isLoading: editing }] = useEditDebtReceiptMutation();
  const [removeReceipt] = useDeleteDebtReceiptMutation();
  const { data: channelData, isError: channelError } = useSpendingChannelsQuery({});
  const channels = channelData?.spendingChannels ?? [];
  const saving = recording || editing;

  const piasters = egpTextToPiasters(amountText);
  const amountValid = piasters !== null && piasters > 0;
  const channelUnchanged = receipt !== undefined && channelId === receipt.channelId;
  // An unchanged channel may be archived: the receipt already uses it, and keeping it changes
  // nothing. Any other channel has to be one the user can still record into.
  const channelKnown =
    channelUnchanged ||
    channelId === null ||
    channels.some((channel) => channel.id === channelId && !channel.archived);
  const canConfirm =
    amountValid &&
    date !== "" &&
    date <= today &&
    channelData !== undefined &&
    channelKnown &&
    !saving;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (!canConfirm || piasters === null || piasters <= 0) return;
    setError(null);
    try {
      if (receipt) {
        // Only what the user changed: an untouched channel, date, amount or note is left out of
        // the patch, so an old Unassigned or archived channel is preserved.
        const patch: EditDebtReceiptBody = {};
        if (piasters !== receipt.amount) patch.amount = piastersToEgpText(piasters);
        if (date !== receipt.date) patch.date = date;
        if (channelId !== receipt.channelId) patch.spendingChannelId = channelId;
        const trimmedNote = note.trim() === "" ? null : note.trim();
        if (trimmedNote !== receipt.note) patch.note = trimmedNote;
        if (Object.keys(patch).length > 0) {
          await edit({ receiptId: receipt.id, ...patch }).unwrap();
        }
        toast.success(t.debtReceiptSavedEdit);
      } else {
        const result = await record({
          debtId: debt.id,
          amount: piastersToEgpText(piasters),
          date,
          spendingChannelId: channelId,
          note: note.trim() === "" ? null : note.trim(),
          requestId,
        }).unwrap();
        toast.success(t.debtReceiptSaved, {
          action: {
            label: t.undo,
            onClick: () => {
              void removeReceipt(result.receipt.id)
                .unwrap()
                .then(() => toast.success(t.debtReceiptUndone))
                .catch(() => toast.error(t.debtReceiptDeleteFailed));
            },
          },
        });
      }
      onClose();
    } catch (cause) {
      const code = (cause as { data?: { code?: string } })?.data?.code;
      setError(
        code === "insufficient_channel_funds" || code === "retroactive_channel_conflict"
          ? "debtReceiptChannelRejected"
          : "debtReceiptFailed",
      );
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="debt-receipt-sheet-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
      }}
      className="paper-stock m-0 mt-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-md p-0 shadow-(--shadow-2) backdrop:bg-ink/30"
    >
      <form onSubmit={confirm} className="space-y-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="debt-receipt-sheet-title" className="font-hand text-2xl">
              {receipt ? t.debtReceiptEditTitle : t.debtReceiptNewTitle}
            </h2>
            <p className="text-sm text-ink-2 wrap-anywhere">{debt.name}</p>
            <p className="text-sm text-ink-2">
              {t.debtReceiptKeepsDebt} <Money value={debt.remainingAmount} lang={lang} />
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
            <Label htmlFor="debt-receipt-amount">{t.debtReceiptAmount}</Label>
            <Input
              id="debt-receipt-amount"
              className="num h-11"
              inputMode="decimal"
              value={amountText}
              placeholder={t.placeholderAmount}
              aria-invalid={!amountValid ? true : undefined}
              onChange={(event) => {
                setAmountText(event.target.value);
                setError(null);
              }}
            />
            <p className="text-xs text-ink-2">{t.debtReceiptAmountHint}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="debt-receipt-date">{t.debtReceiptDate}</Label>
            <Input
              id="debt-receipt-date"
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
          <div className="space-y-1.5">
            <SpendingChannelPicker
              id="debt-receipt-channel"
              label={t.debtReceiptChannel}
              unassignedLabel={channels.length === 0 ? t.unassigned : undefined}
              value={channelId}
              disabled={channelData === undefined}
              channels={channels}
              onChange={(id) => {
                setChannelId(id);
                setError(null);
              }}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="debt-receipt-note">{t.debtReceiptNote}</Label>
            <Input
              id="debt-receipt-note"
              className="h-11"
              maxLength={500}
              value={note}
              placeholder={t.debtReceiptNotePlaceholder}
              onChange={(event) => {
                setNote(event.target.value);
                setError(null);
              }}
            />
          </div>
        </div>

        {(!amountValid || error || channelError || date > today) && (
          <p role="alert" className="text-sm font-medium text-margin">
            {date > today
              ? t.debtReceiptFutureDate
              : !amountValid
                ? t.debtReceiptErrAmount
                : error
                  ? t[error]
                  : t.debtReceiptFailed}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="ghost" className="h-11" onClick={() => dialog.current?.close()}>
            {t.cancel}
          </Button>
          <Button type="submit" className="h-11" disabled={!canConfirm} aria-busy={saving}>
            <PencilLine aria-hidden />
            {saving ? t.debtReceiptSaving : receipt ? t.debtReceiptSaveEdit : t.debtReceiptConfirm}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
