"use client";

import { useEffect, useRef } from "react";
import { Check } from "lucide-react";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/button";
import { namedDate } from "@/lib/installments";
import type { Dict, DictKey, Lang } from "@/lib/i18n";

/** One dated row of the plan, as the review shows it. */
export type ReviewRow = {
  dueDate: string;
  /** The amount the plan expects for this payment. */
  amount: number;
  /** What was paid of it. */
  paidAmount: number;
  status: "unpaid" | "partially_paid" | "settled";
};

/**
 * The whole plan before it is saved: every payment with its number, its date and its amount, the
 * total and the last date. A settled payment carries a check, a partly paid one shows what was
 * paid and what is left. The user can go back to the form, or confirm and save.
 */
export function ScheduleReview({
  t,
  lang,
  rows,
  onEdit,
  onCancel,
  onConfirm,
  saving,
  errorKey,
}: {
  t: Dict;
  lang: Lang;
  /** Every dated row of the plan, paid ones included. */
  rows: ReviewRow[];
  onEdit: () => void;
  /** Leaves the editor without saving anything. */
  onCancel: () => void;
  onConfirm: () => void;
  saving: boolean;
  /** The message shown when the last attempt to save failed. */
  errorKey: DictKey | null;
}) {
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  const paid = rows.reduce((sum, row) => sum + row.paidAmount, 0);
  const last = rows[rows.length - 1];
  const next = rows.findIndex((row) => row.status !== "settled");
  const nextRow = useRef<HTMLLIElement>(null);
  useEffect(() => {
    nextRow.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [next]);

  return (
    <section className="paper-stock-2 relative mt-5 space-y-4 px-4 py-6 shadow-[var(--shadow-1)] sm:px-6">
      <span aria-hidden className="tape -top-3 start-1/3 -rotate-2" />
      <div>
        <h2 className="kicker">{t.daftarReviewTitle}</h2>
        <p className="text-sm text-ink-2">{t.daftarReviewHint}</p>
      </div>

      <ol className="max-h-72 overflow-auto rounded-sm border border-rule p-2 text-sm">
        {rows.map((row, index) => (
          <li
            key={`${row.dueDate}-${index}`}
            ref={index === next ? nextRow : undefined}
            className="flex items-baseline justify-between gap-3 border-b border-rule/60 py-1 last:border-0"
          >
            <span className="num text-ink-2">{index + 1}</span>
            <bdi className="flex-1">{namedDate(row.dueDate, lang)}</bdi>
            {row.status === "settled" ? (
              <span className="flex items-center gap-1 text-ink-2">
                <Check className="size-4 text-green" strokeWidth={3} aria-hidden />
                <Money value={row.amount} lang={lang} />
              </span>
            ) : row.status === "partially_paid" ? (
              <span className="text-end text-ink-2">
                <Money value={row.amount} lang={lang} />
                <small className="block text-xs">
                  {t.daftarPaidPart} <Money value={row.paidAmount} lang={lang} /> · {t.daftarLeftPart}{" "}
                  <Money value={Math.max(0, row.amount - row.paidAmount)} lang={lang} />
                </small>
              </span>
            ) : (
              <Money value={row.amount} lang={lang} />
            )}
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-baseline justify-between gap-2 font-semibold">
        <span>{t.daftarScheduleTotal}</span>
        <span className="text-lg">
          <Money value={total} lang={lang} />
        </span>
      </div>
      <p className="text-sm text-ink-2">
        {t.daftarLast} <bdi>{last ? namedDate(last.dueDate, lang) : "—"}</bdi>
        {paid > 0 && (
          <>
            {" · "}
            {t.daftarPaidSoFar} <Money value={paid} lang={lang} />
          </>
        )}
      </p>

      {errorKey && (
        <p role="alert" className="text-sm font-medium text-margin">
          {t[errorKey]}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="ghost" className="h-11" onClick={onCancel} disabled={saving}>
          {t.cancel}
        </Button>
        <Button type="button" variant="outline" className="h-11" onClick={onEdit} disabled={saving}>
          {t.daftarEditSchedule}
        </Button>
        <Button type="button" className="h-11" onClick={onConfirm} disabled={saving} aria-busy={saving}>
          {saving ? t.daftarCreating : t.daftarConfirmSchedule}
        </Button>
      </div>
    </section>
  );
}
