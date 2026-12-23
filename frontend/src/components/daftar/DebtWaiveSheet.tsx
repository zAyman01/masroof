"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/button";
import { namedDate } from "@/lib/installments";
import type { Dict, DictKey, Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useWaiveDebtDatesMutation } from "@/store/api";
import type { PersonalDebtDto } from "@/services/debts";

/**
 * The sheet that removes the dates the lender agreed to drop.
 *
 * Only the dates the user picks are removed, and an overdue date can be picked too: the lender
 * agreed to it. The debt and its payments stay exactly as they are, and the money the removed
 * dates covered goes back to flexible repayment.
 */
export function DebtWaiveSheet({
  debt,
  t,
  lang,
  onClose,
}: {
  /** The debt whose dates are being removed. */
  debt: PersonalDebtDto;
  t: Dict;
  lang: Lang;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [error, setError] = useState<DictKey | null>(null);
  const [waive, { isLoading: saving }] = useWaiveDebtDatesMutation();

  /** The dates that still stand and still owe money: the ones the lender can still drop. */
  const rows = useMemo(
    () => (debt.schedule?.rows ?? []).filter((row) => !row.waived && row.unpaidAmount > 0),
    [debt.schedule],
  );

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  function toggle(id: number) {
    setPicked((current) => (current.includes(id) ? current.filter((row) => row !== id) : [...current, id]));
    setError(null);
  }

  async function confirm() {
    if (picked.length === 0) {
      setError("debtWaiveNone");
      return;
    }
    try {
      await waive({ debtId: debt.id, rowIds: picked }).unwrap();
      toast.success(t.debtWaiveSaved);
      onClose();
    } catch {
      setError("debtWaiveFailed");
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="debt-waive-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
      }}
      className="paper-stock m-0 mt-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-md p-0 shadow-(--shadow-2) backdrop:bg-ink/30"
    >
      <div className="space-y-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="debt-waive-title" className="font-hand text-2xl">
              {t.debtWaiveTitle}
            </h2>
            <p className="text-sm text-ink-2 wrap-anywhere">{debt.name}</p>
            <p className="mt-1 text-sm text-ink-2">{t.debtWaiveIntro}</p>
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

        <ul className="space-y-1">
          {rows.map((row) => {
            const checked = picked.includes(row.id);
            return (
              <li key={row.id}>
                <label
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-sm border-b border-rule/70 px-1 py-1.5",
                    checked && "bg-note/30",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-5 accent-green"
                      checked={checked}
                      onChange={() => toggle(row.id)}
                    />
                    <bdi className="text-sm">{namedDate(row.dueDate, lang)}</bdi>
                    {row.overdue && <span className="stamp px-1.5 py-0.5 text-xs">{t.daftarOverdue}</span>}
                  </span>
                  <span className="num text-sm">
                    <Money value={row.unpaidAmount} lang={lang} />
                  </span>
                </label>
              </li>
            );
          })}
        </ul>

        {error && (
          <p role="alert" className="text-sm font-medium text-margin">
            {t[error]}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="ghost" className="h-11" onClick={onClose} disabled={saving}>
            {t.cancel}
          </Button>
          <Button type="button" className="h-11" onClick={() => void confirm()} disabled={saving} aria-busy={saving}>
            {t.debtWaiveConfirm}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
