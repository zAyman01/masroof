"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/button";
import type { Dict, Lang } from "@/lib/i18n";
import { namedDate } from "@/lib/installments";
import type { PersonalDebtDto } from "@/services/debts";
import { useDebtDepositsQuery, useLinkDebtDepositMutation } from "@/store/api";

export function DebtDepositSheet({
  debt, lang, t, onConvert, onClose,
}: {
  debt: PersonalDebtDto;
  lang: Lang;
  t: Dict;
  onConvert: (id: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { data, isFetching, isError, refetch } = useDebtDepositsQuery(undefined, { refetchOnMountOrArgChange: true });
  const [link, { isLoading, isError: failed, reset }] = useLinkDebtDepositMutation();
  const [selection, setSelection] = useState<{ id: number; requestId: string } | null>(null);
  const deposits = data?.deposits ?? [];
  const chosen = deposits.find((deposit) => deposit.id === selection?.id);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function confirm() {
    if (!selection || !chosen || isFetching || isError || isLoading) return;
    try {
      const { receipt } = await link({
        debtId: debt.id,
        transactionId: chosen.id,
        requestId: selection.requestId,
      }).unwrap();
      toast.success(t.debtMatched, {
        action: { label: t.undo, onClick: () => onConvert(receipt.id) },
      });
      onClose();
    } catch {
      // The mutation exposes the failure inline and refreshes eligibility.
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="deposit-title"
      onClose={onClose}
      className="paper-stock m-0 mt-auto w-full max-w-lg rounded-t-md p-0 shadow-(--shadow-2) backdrop:bg-ink/30"
    >
      <div className="flex max-h-[90dvh] flex-col gap-3 p-4 wrap-anywhere">
        <h2 id="deposit-title" className="font-hand text-2xl">{t.debtMatch} · {debt.name}</h2>
        <p className="text-sm text-ink-2">{t.debtMatchHelp}</p>
        {isError ? (
          <Button variant="outline" onClick={() => refetch()}>{t.retry}</Button>
        ) : (
          <div className="space-y-2 overflow-y-auto" aria-busy={isFetching}>
            {isFetching && <progress className="w-full" />}
            {!isFetching && !deposits.length && <p>{t.debtMatchEmpty}</p>}
            {deposits.map((deposit) => (
              <label key={deposit.id} className="flex cursor-pointer items-start gap-3 rounded-md border border-rule p-3 has-checked:border-green">
                <input
                  type="radio"
                  name="deposit"
                  className="mt-1 size-5 shrink-0"
                  disabled={isLoading || isFetching}
                  checked={chosen?.id === deposit.id}
                  onChange={() => {
                    reset();
                    setSelection({ id: deposit.id, requestId: crypto.randomUUID?.() ?? `deposit-${Date.now()}` });
                  }}
                />
                <span className="min-w-0 text-sm wrap-anywhere">
                  <Money value={deposit.amount} lang={lang} /> · <bdi>{namedDate(deposit.date, lang)}</bdi>
                  <span className="block">{lang === "ar" ? deposit.categoryNameAr : deposit.categoryNameEn} · {deposit.channelName ?? t.unassigned}</span>
                  {deposit.note && <bdi className="block text-ink-2">{deposit.note}</bdi>}
                </span>
              </label>
            ))}
          </div>
        )}
        {failed && <p role="alert" className="text-sm text-margin">{t.debtMatchFailed}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" className="h-11" onClick={onClose}>{t.cancel}</Button>
          <Button className="h-11" disabled={!chosen || isError || isLoading || isFetching} onClick={confirm}>
            {t.debtMatchConfirm}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
