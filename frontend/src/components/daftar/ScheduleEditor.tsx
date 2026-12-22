"use client";

import { useEffect, useId, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import { fill } from "@/lib/insights";
import { applyDraftChange, draftTotal, namedDate, type ScheduleDraft } from "@/lib/installments";
import type { Dict, Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * The schedule being entered: every payment with its date and amount.
 *
 * The amount changes inline or through the First / Last / dated shortcuts, and the total and the
 * last date follow every change. The changed payments are highlighted, and one of them can go back
 * to the regular amount.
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
  const ids = useId();
  const [targetChoice, setTargetChoice] = useState(0);
  const [shortcutText, setShortcutText] = useState("");
  /** The payment being typed in, with the text as typed. */
  const [editing, setEditing] = useState<{ index: number; text: string } | null>(null);
  const shortcutAmount = egpTextToPiasters(shortcutText);
  const total = draftTotal(rows);
  const last = rows[rows.length - 1];
  /** The chosen payment, kept inside the schedule when the count changes. */
  const target = Math.min(targetChoice, Math.max(0, rows.length - 1));
  /** The amount typed in a payment cannot be read. */
  const broken = editing !== null && editing.text !== "" && egpTextToPiasters(editing.text) === null;
  /** The amount of a payment is still being typed. */
  const typing = editing !== null && editing.text === "";
  const invalid = rows.some((row) => row.amount <= 0) || broken || typing || (shortcutText !== "" && shortcutAmount === null);

  useEffect(() => {
    onValidityChange?.(invalid);
  }, [invalid, onValidityChange]);

  function apply(index: number, scope: "one" | "from", amount: number) {
    onChange(applyDraftChange(rows, { index, scope, amount }));
  }

  function applyShortcut(scope: "one" | "from") {
    if (shortcutAmount === null) return;
    apply(target, scope, shortcutAmount);
    setShortcutText("");
  }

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
          <p className="font-semibold">{last ? <bdi>{namedDate(last.dueDate, lang)}</bdi> : "—"}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="text-sm text-ink-2">{fill(t.daftarPaymentsCount, { n: String(rows.length) })}</p>
        <Button
          type="button"
          variant="link"
          className="min-h-9 px-0 text-sm text-blue"
          onClick={() => {
            onChange(rows.map((row) => ({ ...row, amount: regularAmount })));
            setEditing(null);
          }}
        >
          {t.daftarEqualPayments}
        </Button>
      </div>

      <details className="rounded-sm border border-rule bg-green-soft/40 p-3">
        <summary className="cursor-pointer font-display text-lg font-bold">{t.daftarShortcutsTitle}</summary>
        <div className="mt-3 space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <Button
              type="button"
              variant={target === 0 ? "default" : "outline"}
              aria-pressed={target === 0}
              onClick={() => setTargetChoice(0)}
            >
              {t.daftarFirstPayment}
            </Button>
            <div>
              <Label htmlFor={`${ids}-target`} className="sr-only">
                {t.daftarChoosePayment}
              </Label>
              <NativeSelect
                id={`${ids}-target`}
                value={target}
                onChange={(event) => setTargetChoice(Number(event.target.value))}
              >
                {rows.map((row, index) => (
                  <option key={row.id ?? `${row.dueDate}-${index}`} value={index}>
                    {index + 1} · {namedDate(row.dueDate, lang)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button
              type="button"
              variant={target === rows.length - 1 ? "default" : "outline"}
              aria-pressed={target === rows.length - 1}
              onClick={() => setTargetChoice(rows.length - 1)}
            >
              {t.daftarLastPayment}
            </Button>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${ids}-shortcut`}>{t.daftarNewAmount}</Label>
            <div className="flex items-center gap-2">
              <Input
                id={`${ids}-shortcut`}
                className="num h-11"
                inputMode="decimal"
                value={shortcutText}
                placeholder={t.placeholderAmount}
                aria-invalid={shortcutText !== "" && shortcutAmount === null ? true : undefined}
                onChange={(event) => setShortcutText(event.target.value)}
              />
              <Button
                type="button"
                className="h-11 shrink-0"
                disabled={shortcutAmount === null}
                onClick={() => applyShortcut("one")}
              >
                {t.daftarApply}
              </Button>
            </div>
            {rows.length > 1 && (
              <Button
                type="button"
                variant="link"
                className="min-h-9 px-0 text-sm text-blue"
                disabled={shortcutAmount === null}
                onClick={() => applyShortcut("from")}
              >
                {t.daftarFromHere}
              </Button>
            )}
            {shortcutText !== "" && shortcutAmount === null && (
              <p role="alert" className="text-sm text-margin">
                {t.daftarErrAmount}
              </p>
            )}
          </div>
        </div>
      </details>

      <ol className="space-y-1">
        {rows.map((row, index) => {
          const isChanged = changed[index] === true;
          const isBroken = broken && editing?.index === index;
          const text = editing?.index === index ? editing.text : piastersToEgpText(row.amount);
          const canReset = row.amount !== regularAmount || isBroken;
          return (
            <li
              key={row.id ?? `${row.dueDate}-${index}`}
              className={cn(
                "grid grid-cols-[1.5rem_1fr_auto] items-center gap-2 rounded-sm border-b border-rule/70 px-1 py-1.5",
                isChanged && "bg-note/30",
              )}
            >
              <span className="num text-sm text-ink-2">{index + 1}</span>
              <bdi className="text-sm">{namedDate(row.dueDate, lang)}</bdi>
              <div className="flex items-center gap-1">
                <Input
                  aria-label={`${t.daftarPayRow} ${index + 1}`}
                  className="num h-10 w-28 text-end"
                  inputMode="decimal"
                  value={text}
                  aria-invalid={isBroken ? true : undefined}
                  onFocus={() => setEditing({ index, text: piastersToEgpText(row.amount) })}
                  onChange={(event) => {
                    const next = event.target.value;
                    setEditing({ index, text: next });
                    const amount = egpTextToPiasters(next);
                    if (amount !== null) apply(index, "one", amount);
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
                    aria-label={t.daftarResetPayment}
                    onClick={() => resetRow(index)}
                  >
                    <RotateCcw aria-hidden />
                  </Button>
                )}
              </div>
              {isBroken && (
                <p role="alert" className="col-span-3 text-sm text-margin">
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
