"use client";

import { useCallback, useId, useMemo, useState } from "react";
import { CalendarPlusIcon } from "lucide-react";
import { toast } from "sonner";
import { ScheduleEditor } from "@/components/daftar/ScheduleEditor";
import { ScheduleReview, type ReviewRow } from "@/components/daftar/ScheduleReview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import { fill } from "@/lib/insights";
import {
  draftChanged,
  draftOverrides,
  draftRows,
  draftTotal,
  planBase,
  type ScheduleDraft,
  type ScheduleOverrides,
} from "@/lib/installments";
import type { Dict, Lang } from "@/lib/i18n";
import { useScheduleDebtMutation } from "@/store/api";
import type { PersonalDebtDto } from "@/services/debts";
import { formatMoney } from "@masroof/domain/money";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COUNT_RE = /^\d{1,3}$/;

/**
 * The form that agrees a repayment schedule for a debt.
 *
 * The dates and the amounts are entered like an installment plan's schedule, and the whole list
 * is reviewed before anything is saved: the dated rows, their total and the finish line. The
 * total has to add up to what the debt still owes, so the schedule covers the debt exactly and
 * never covers it twice. Agreeing a schedule writes no money: no debt, no expense, no channel
 * movement.
 */
export function DebtScheduleForm({
  t,
  lang,
  today,
  debt,
  onDone,
}: {
  t: Dict;
  lang: Lang;
  today: string;
  /** The debt the schedule is agreed for. */
  debt: PersonalDebtDto;
  onDone: () => void;
}) {
  const ids = useId();
  const [stage, setStage] = useState<"form" | "review">("form");
  const [dueDate, setDueDate] = useState(today);
  const [countText, setCountText] = useState("1");
  const [amountText, setAmountText] = useState(() => piastersToEgpText(debt.remainingAmount));
  const [overrides, setOverrides] = useState<ScheduleOverrides>({});
  const [scheduleInvalid, setScheduleInvalid] = useState(false);
  const [failed, setFailed] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [schedule, { isLoading: saving }] = useScheduleDebtMutation();

  const amountPiasters = egpTextToPiasters(amountText);
  const countNumber = COUNT_RE.test(countText) ? Number(countText) : 0;
  const base = useMemo<ScheduleDraft[]>(() => {
    if (amountPiasters === null || amountPiasters <= 0 || countNumber < 1 || countNumber > 600) return [];
    if (!DATE_RE.test(dueDate)) return [];
    return planBase(dueDate, countNumber, amountPiasters, Number(dueDate.slice(8, 10)) || 1);
  }, [amountPiasters, countNumber, dueDate]);
  const rows = useMemo(() => draftRows(base, overrides), [base, overrides]);
  /** The equal rows the editor started from: the highlight is the difference. */
  const changed = rows.map((row, index) => draftChanged(row, base[index]));
  const total = draftTotal(rows);
  /** The schedule has to cover what the debt still owes, exactly once. */
  const matches = total === debt.remainingAmount;
  const reviewRows = useMemo<ReviewRow[]>(
    () => rows.map((row) => ({ dueDate: row.dueDate, amount: row.amount, paidAmount: 0, status: "unpaid" as const })),
    [rows],
  );

  const handleValidity = useCallback((value: boolean) => setScheduleInvalid(value), []);

  async function save() {
    setFailed(false);
    setConflict(false);
    if (!matches || rows.length === 0) return;
    try {
      await schedule({
        debtId: debt.id,
        schedule: rows.map((row) => ({ dueDate: row.dueDate, plannedAmount: piastersToEgpText(row.amount) })),
        total: piastersToEgpText(total),
        finishDate: rows[rows.length - 1]!.dueDate,
      }).unwrap();
      toast.success(t.debtScheduleSaved);
      onDone();
    } catch (cause) {
      const status = (cause as { status?: number })?.status;
      setConflict(status === 409);
      setFailed(status !== 409);
    }
  }

  if (stage === "review") {
    return (
      <ScheduleReview
        t={t}
        lang={lang}
        rows={reviewRows}
        onEdit={() => setStage("form")}
        onCancel={onDone}
        onConfirm={() => void save()}
        saving={saving}
        errorKey={conflict ? "debtScheduleChanged" : failed ? "debtScheduleFailed" : null}
      />
    );
  }

  return (
    <section aria-labelledby={`${ids}-title`} className="paper-stock-2 relative mt-5 space-y-4 px-4 py-6 shadow-[var(--shadow-1)] sm:rotate-[0.3deg] sm:px-6">
      <span aria-hidden className="tape -top-3 start-1/3 -rotate-2" />
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (rows.length === 0 || !matches || scheduleInvalid) return;
          setStage("review");
        }}
        className="grid gap-x-5 gap-y-4 sm:grid-cols-2"
      >
        <div className="sm:col-span-2">
          <h2 id={`${ids}-title`} className="font-hand text-2xl">
            {t.debtScheduleTitle}
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            {fill(t.debtScheduleMustMatch, { left: formatMoney(debt.remainingAmount, lang) })}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-date`}>{t.debtScheduleFirst}</Label>
          <Input
            id={`${ids}-date`}
            type="date"
            className="num h-11"
            value={dueDate}
            disabled={saving}
            onChange={(event) => setDueDate(event.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-count`}>{t.debtScheduleCount}</Label>
          <Input
            id={`${ids}-count`}
            type="number"
            min={1}
            max={600}
            inputMode="numeric"
            className="num h-11"
            value={countText}
            disabled={saving}
            onChange={(event) => setCountText(event.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-amount`}>{t.debtScheduleAmount}</Label>
          <Input
            id={`${ids}-amount`}
            className="num h-11"
            inputMode="decimal"
            value={amountText}
            placeholder={t.placeholderAmount}
            disabled={saving}
            onChange={(event) => setAmountText(event.target.value)}
          />
        </div>

        <ScheduleEditor
          t={t}
          lang={lang}
          rows={rows}
          changed={changed}
          regularAmount={amountPiasters ?? 0}
          onChange={(next) => setOverrides(draftOverrides(base, next))}
          onValidityChange={handleValidity}
        />

        {!matches && rows.length > 0 && (
          <p role="alert" className="text-sm font-medium text-margin sm:col-span-2">
            {fill(t.debtScheduleMustMatch, { left: formatMoney(debt.remainingAmount, lang) })}
          </p>
        )}

        {failed && (
          <p role="alert" className="text-sm font-medium text-margin sm:col-span-2">
            {t.debtScheduleFailed}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
          <Button type="button" variant="ghost" className="h-12" onClick={onDone} disabled={saving}>
            {t.cancel}
          </Button>
          <Button type="submit" className="h-12 text-base" disabled={saving || scheduleInvalid || !matches} aria-busy={saving}>
            <CalendarPlusIcon aria-hidden />
            {t.daftarReviewSchedule}
          </Button>
        </div>
      </form>
    </section>
  );
}
