"use client";

import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import { fill } from "@/lib/insights";
import { draftTotal, isScheduleDate, namedDate, type ScheduleDraft } from "@/lib/installments";
import type { Dict, Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * The schedule being entered: every payment with its date and amount.
 *
 * The amount changes inline, and the total and last date follow every change.
 */
export function ScheduleEditor({
  t,
  lang,
  rows,
  changed,
  regularAmount,
  onChange,
  onValidityChange,
}: {
  t: Dict;
  lang: Lang;
  rows: ScheduleDraft[];
  /** Which payments the user changed. */
  changed: boolean[];
  /** The regular amount a reset goes back to. */
  regularAmount: number;
  onChange: (rows: ScheduleDraft[]) => void;
  /** Told when a payment has no usable amount yet, so the review can wait. */
  onValidityChange?: (invalid: boolean) => void;
}) {
  /** The payment being typed in, with the text as typed. */
  const [editing, setEditing] = useState<{ index: number; text: string } | null>(null);
  const total = draftTotal(rows);
  const last = rows[rows.length - 1];
  const badDates = rows.map((row, index) => !isScheduleDate(row.dueDate)
    || (index > 0 && row.dueDate <= rows[index - 1]!.dueDate));
  const invalid = rows.some((row) => row.amount <= 0) || badDates.includes(true);

  useEffect(() => {
    onValidityChange?.(invalid);
  }, [invalid, onValidityChange]);

  function resetRow(index: number) {
    onChange(rows.map((row, position) => (position === index ? { ...row, amount: regularAmount } : row)));
    setEditing(null);
  }

  return (
    <div className="sm:col-span-2 space-y-3">
      <div
        className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b-[3px] border-double border-ink pb-1"
        aria-live="polite"
      >
        <div>
          <p className="kicker">{t.daftarScheduleTotal}</p>
          <p className="text-xl font-semibold">
            <Money value={total} lang={lang} />
          </p>
        </div>
        <div className="text-end">
          <p className="kicker">{t.daftarFinalDate}</p>
          <p className="font-semibold">{last && !badDates.includes(true) ? <bdi>{namedDate(last.dueDate, lang)}</bdi> : "—"}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="text-sm text-ink-2">{fill(t.daftarPaymentsCount, { n: String(rows.length) })}</p>
        <Button
          type="button"
          variant="link"
          className="min-h-11 px-0 text-sm text-blue"
          onClick={() => {
            onChange(rows.map((row) => ({ ...row, amount: regularAmount })));
            setEditing(null);
          }}
        >
          {t.daftarEqualPayments}
        </Button>
      </div>

      <ol className="max-h-[18rem] space-y-1 overflow-y-auto overscroll-contain pe-2">
        {rows.map((row, index) => {
          const isChanged = changed[index] === true;
          const isBroken = row.amount <= 0;
          const text = editing?.index === index ? editing.text : piastersToEgpText(row.amount);
          const canReset = row.amount !== regularAmount || isBroken;
          return (
            <li
              key={row.id ?? `new-${index}`}
              className={cn(
                "grid grid-cols-[1.25rem_minmax(0,1fr)] items-center gap-2 rounded-sm border-b border-rule/70 px-1 py-1.5 sm:grid-cols-[1.5rem_1fr_auto]",
                isChanged && "bg-note/30",
              )}
            >
              <span className="num text-sm text-ink-2">{index + 1}</span>
              {index === 0 ? <bdi className="text-sm">{namedDate(row.dueDate, lang)}</bdi> : <div>
                <Input type="date" className="num h-11 min-w-0" aria-label={`${t.daftarHomeDue} ${index + 1}`}
                  aria-invalid={badDates[index] || undefined} value={row.dueDate}
                  onChange={(event) => onChange(rows.map((item, position) => position === index
                    ? { ...item, dueDate: event.target.value } : item))} />
                {badDates[index] && <p role="alert" className="text-sm text-margin">{t.daftarDateOrder}</p>}
              </div>}
              <div className="col-start-2 flex items-center gap-1 sm:col-start-3">
                <Input
                  aria-label={`${t.daftarPayRow} ${index + 1}`}
                  className="num h-11 w-28 text-end"
                  inputMode="decimal"
                  value={text}
                  aria-invalid={isBroken ? true : undefined}
                  onFocus={() => setEditing({ index, text: piastersToEgpText(row.amount) })}
                  onChange={(event) => {
                    const next = event.target.value;
                    setEditing({ index, text: next });
                    const amount = egpTextToPiasters(next);
                    onChange(rows.map((item, position) => position === index ? { ...item, amount: amount ?? 0 } : item));
                  }}
                  onBlur={() => {
                    // A half-typed amount stays visible, so the user can finish it.
                    if (editing && editing.text !== "" && egpTextToPiasters(editing.text) === null) return;
                    setEditing(null);
                  }}
                />
                {canReset && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11"
                    aria-label={t.daftarResetPayment}
                    onClick={() => resetRow(index)}
                  >
                    <RotateCcw aria-hidden />
                  </Button>
                )}
              </div>
              {isBroken && (
                <p role="alert" className="col-span-full text-sm text-margin">
                  {t.daftarErrAmount}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
